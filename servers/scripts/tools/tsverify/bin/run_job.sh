#!/bin/bash
# ==============================================================================
# Job Wrapper Script (run_job.sh) - Slim Architecture (Pure AWK JSON Parser)
# Usage: ./bin/run_job.sh [ODATE]
# ==============================================================================

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
BASE_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
LOG_DIR="$BASE_DIR/logs"
JOB_DIR="$BASE_DIR/config/jobs"

ODATE="${1:-$(date +%Y%m%d)}"

# JSON 값 추출 헬퍼 함수 (순수 AWK 사용 - Windows/Linux 100% 호환 및 \r 정제)
get_json_val() {
    local json_file="$1"
    local json_key="$2"
    
    # 예: .ASIS.DB_TYPE -> SVR="ASIS", KEY="DB_TYPE" / .TARGET_CSV -> KEY="TARGET_CSV"
    local svr_key=$(echo "$json_key" | awk -F'.' '{print $(NF-1)}')
    local attr_key=$(echo "$json_key" | awk -F'.' '{print $NF}')
    
    awk -v svr="$svr_key" -v attr="$attr_key" '
    BEGIN { in_svr = 0 }
    {
        gsub(/\r/, "", $0)
        # 계층 구조 블록 진입 체크
        if (svr != "" && $0 ~ "\"" svr "\"") { in_svr = 1; next }
        if (in_svr && $0 ~ /}/) { in_svr = 0 }
        
        # 최상위 키 또는 블록 내부 키 매칭
        if ((svr == "" || in_svr == 1) && $0 ~ "\"" attr "\"") {
            split($0, arr, ":")
            val = arr[2]
            gsub(/[ \t\r\n\",]/, "", val)
            print val
            exit
        }
    }' "$json_file"
}

# 1. 중앙 Meta DB 공통 설정 로드
GLOBAL_CONF="$BASE_DIR/config/tsverify.conf"
if [ ! -f "$GLOBAL_CONF" ]; then
    echo "[ERROR] Global config file not found: $GLOBAL_CONF"
    exit 1
fi
source "$GLOBAL_CONF"

# 모듈 실행 및 결과 적재 함수
execute_and_load() {
    local SVR_TYPE="$1"
    local JOB_JSON="$2"
    local JOB_NAME="$3"
    local NEXT_SEQ="$4"
    local TARGET_CSV="$5"
    
    # JSON 접속 정보 환경변수 할당
    export DB_TYPE=$(get_json_val "$JOB_JSON" ".$SVR_TYPE.DB_TYPE")
    local HOST_IP=$(get_json_val "$JOB_JSON" ".$SVR_TYPE.HOST_IP")
    local PORT=$(get_json_val "$JOB_JSON" ".$SVR_TYPE.PORT")
    local USER=$(get_json_val "$JOB_JSON" ".$SVR_TYPE.USER")
    local PASS=$(get_json_val "$JOB_JSON" ".$SVR_TYPE.PASSWORD")
    local DB_NAME=$(get_json_val "$JOB_JSON" ".$SVR_TYPE.DB_NAME")
    
    if [ "$DB_TYPE" -eq 2 ] 2>/dev/null; then
        export ORA_HOST="$HOST_IP"
        export ORA_PORT="$PORT"
        export ORA_USER="$USER"
        export ORA_PASS="$PASS"
        export ORA_SID="$DB_NAME"
    elif [ "$DB_TYPE" -eq 4 ] 2>/dev/null; then
        export MY_HOST="$HOST_IP"
        export MY_PORT="$PORT"
        export MY_USER="$USER"
        export MY_PASS="$PASS"
        export MY_DB="$DB_NAME"
    fi
    export INPUT_CSV_FORMAT=3

    echo "[INFO] Running Core Engine for $SVR_TYPE..."
    "$SCRIPT_DIR/tsverify.sh" "$TARGET_CSV"
    
    local LATEST_CSV=$(ls -t "$LOG_DIR"/tsverify_result_*.csv 2>/dev/null | head -1)
    local INSERT_SQL="$LOG_DIR/insert_${SVR_TYPE}_${ODATE}_${NEXT_SEQ}.sql"
    
    if [ -f "$LATEST_CSV" ]; then
        tail -n +2 "$LATEST_CSV" | awk -F',' -v odate="$ODATE" -v seq="$NEXT_SEQ" -v jname="$JOB_NAME" -v stype="$SVR_TYPE" '
        {
            tbl = $1; col = $2; r_cnt = $3; val = $4; status = $5
            
            if (!seen_row_cnt[tbl]) {
                print "INSERT INTO TB_VERIFY_RAW_LOG (ODATE, JOB_NAME, EXEC_SEQ, SERVER_TYPE, TABLE_NAME, COLUMN_NAME, METRIC_VALUE, VERIFY_STATUS) VALUES (\x27" odate "\x27, \x27" jname "\x27, " seq ", \x27" stype "\x27, \x27" tbl "\x27, \x27ROW_COUNT\x27, \x27" r_cnt "\x27, \x27" status "\x27) ON DUPLICATE KEY UPDATE METRIC_VALUE=VALUES(METRIC_VALUE), VERIFY_STATUS=VALUES(VERIFY_STATUS);"
                seen_row_cnt[tbl] = 1
            }
            
            print "INSERT INTO TB_VERIFY_RAW_LOG (ODATE, JOB_NAME, EXEC_SEQ, SERVER_TYPE, TABLE_NAME, COLUMN_NAME, METRIC_VALUE, VERIFY_STATUS) VALUES (\x27" odate "\x27, \x27" jname "\x27, " seq ", \x27" stype "\x27, \x27" tbl "\x27, \x27" col "\x27, \x27" val "\x27, \x27" status "\x27) ON DUPLICATE KEY UPDATE METRIC_VALUE=VALUES(METRIC_VALUE), VERIFY_STATUS=VALUES(VERIFY_STATUS);"
        }' > "$INSERT_SQL"

        mysql -h "$META_HOST" -P "$META_PORT" -u "$META_USER" -p"$META_PASS" -D "$META_DB" < "$INSERT_SQL"
        rm -f "$INSERT_SQL"
    fi
    echo "[INFO] $SVR_TYPE Data Successfully Loaded to Meta DB."
}

# 2. jobs 디렉토리의 모든 JSON 자동 순회 실행
shopt -s nullglob
for JOB_JSON in "$JOB_DIR"/*.json; do
    JOB_NAME=$(basename "$JOB_JSON" .json)
    
    echo "[INFO] =================================================="
    echo "[INFO] Processing Job File: $(basename "$JOB_JSON") (JOB_NAME: $JOB_NAME)"
    
    TARGET_CSV_REL=$(get_json_val "$JOB_JSON" ".TARGET_CSV")
    
    # 상대 경로 정제 (../config/target_crm.csv -> config/target_crm.csv)
    CLEAN_REL=$(echo "$TARGET_CSV_REL" | sed 's|^\.\./||')
    TARGET_CSV="$BASE_DIR/$CLEAN_REL"

    MAX_SEQ=$(mysql -h "$META_HOST" -P "$META_PORT" -u "$META_USER" -p"$META_PASS" -D "$META_DB" -sN -e "
        SELECT IFNULL(MAX(EXEC_SEQ), 0) FROM TB_VERIFY_RAW_LOG 
        WHERE ODATE = '$ODATE' AND JOB_NAME = '$JOB_NAME'
    " 2>/dev/null)
    MAX_SEQ="${MAX_SEQ:-0}"
    NEXT_SEQ=$((MAX_SEQ + 1))
    echo "[INFO] Job Started -> ODATE: $ODATE | EXEC_SEQ: $NEXT_SEQ | JOB_NAME: $JOB_NAME"

    execute_and_load "ASIS" "$JOB_JSON" "$JOB_NAME" "$NEXT_SEQ" "$TARGET_CSV"
    execute_and_load "TOBE" "$JOB_JSON" "$JOB_NAME" "$NEXT_SEQ" "$TARGET_CSV"

done

echo "[INFO] All Jobs Completed Successfully."
