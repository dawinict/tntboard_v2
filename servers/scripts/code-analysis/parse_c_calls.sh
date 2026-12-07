#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

usage() {
    cat <<'USAGE'
사용법:
  parse_c_calls.sh [-d] <biz_se_cd>
옵션:
  -d    디버그 모드. 종료 후 임시/복구 파일을 삭제하지 않음.
설명:
  DB에 수집된 C소스(.cp, .sqc) 파일명 목록을 동적으로 가져와, 
  쉘 스크립트(.sh, .ts) 내에서 해당 프로그램이 독립된 단어로 호출되는 종속성을 추출합니다.
USAGE
}

CA_DEBUG=0
while getopts "dh" opt; do
    case "$opt" in
        d) CA_DEBUG=1 ;;
        h) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done
shift $((OPTIND - 1))
if (( $# != 1 )); then usage >&2; exit 2; fi

ca_load_config
ca_init_logging
trap 'ca_unexpected_error "$?" "$LINENO"' ERR
ca_info "C프로그램 호출 파싱 시작: script=${0##*/}, pid=$$ (디버그: ${CA_DEBUG})"

BIZ_SE_CD="$1"
ca_find_db_client
ca_prepare_temp
trap ca_cleanup EXIT
ca_prepare_database

BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"
LOG_DIR="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
CA_SQL_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${0##*/}.sql"
CA_STATE_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${0##*/}.state"
LOG_FILE="${CA_TEMP_DIR}/business_logs.tsv"
PARSED_FILE="${CA_TEMP_DIR}/parsed_content.txt"
C_MASTER_FILE="${CA_TEMP_DIR}/c_master.dat"

# ==============================================================================
# 1단계: DB에서 C 프로그램 마스터 목록 동적 구축 (확장자 제거)
# ==============================================================================
ca_info "DB에서 C 프로그램(.cp, .sqc) 목록을 추출하여 마스터를 구축합니다..."
MASTER_QUERY="SELECT DISTINCT SUBSTRING_INDEX(file_name, '.', 1) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN ('cp', 'sqc');"
ca_db --batch --skip-column-names --raw -e "$MASTER_QUERY" > "$C_MASTER_FILE" || exit 1

MASTER_COUNT=$(wc -l < "$C_MASTER_FILE" | tr -d '[:space:]')
if (( MASTER_COUNT == 0 )); then
    ca_info "분석할 C 프로그램 마스터가 존재하지 않습니다 (cp, sqc 파일 없음). 작업을 종료합니다."
    exit 0
fi
ca_info "C 프로그램 마스터 추출 완료: 총 ${MASTER_COUNT}개 프로그램 대기 중"

# 정규식 패턴 빌드 (표준 정규식 단어 경계 처리)
MASTER_REGEX=""
while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line//[$'\r\n\t ']/}"; [[ -z "$line" ]] && continue
    line="$(printf '%s' "$line" | sed -e 's/[][\\.^$*+?(){}|]/\\&/g')"
    MASTER_REGEX="${MASTER_REGEX:+$MASTER_REGEX|}${line}"
done < "$C_MASTER_FILE"
# 단어 경계(\< \>) 대신 표준 정규식 문법 활용 (호환성 문제 완벽 해결)
MASTER_REGEX="(^|[^A-Za-z0-9_])(${MASTER_REGEX})([^A-Za-z0-9_]|$)"

# ==============================================================================
# 2단계: 파싱 대상(Shell) 통계 조회 및 상태 복구(Resume)
# ==============================================================================
TARGET_EXTS="sh"
IFS=',' read -r -a ext_array <<< "$TARGET_EXTS"
sql_in_clause=""
for ext in "${ext_array[@]}"; do
    ext="${ext//[[:space:]]/}"; [[ -n "$ext" ]] && sql_in_clause="${sql_in_clause:+$sql_in_clause,}'${ext,,}'"
done

LAST_ID=0
if [[ -f "$CA_STATE_FILE" ]]; then
    LAST_ID=$(cat "$CA_STATE_FILE")
    ca_info "이전 상태 발견: log_id > ${LAST_ID} 부터 이어서(Resume) 파싱합니다."
    printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
else
    ca_info "새로운 작업을 시작합니다."
    # c_call 타입 초기화
    printf 'START TRANSACTION;\nDELETE D FROM rsync_terastream_deps D JOIN rsync_terastream_logs L ON L.id = D.log_id WHERE L.biz_se_cd = %s AND D.ref_type = '\''c_call'\'';\n' "$BIZ_SQL" > "$CA_SQL_FILE"
fi

sql_escape() { local val="$1"; val="${val//\\/\\\\}"; val="${val//\'/\'\'}"; printf "'%s'" "$val"; }

ca_info "파싱 대상 데이터 통계를 조회합니다..."
STATS_QUERY="SELECT COUNT(id), IFNULL(MIN(id), 0), IFNULL(MAX(id), 0) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN (${sql_in_clause}) AND id > ${LAST_ID}"
STATS_RESULT=$(ca_db --batch --skip-column-names --raw -e "$STATS_QUERY" || echo "0 0 0")
read -r TOTAL_TARGETS MIN_TARGET_ID MAX_TARGET_ID <<< "$STATS_RESULT"

if (( TOTAL_TARGETS == 0 )); then 
    ca_info "파싱할 잔여 파일이 없습니다."
    rm -f "$CA_SQL_FILE" "${CA_STATE_FILE:-}"
    exit 0
fi

CHUNK_SIZE=100
TOTAL_CHUNKS=$(( (TOTAL_TARGETS + CHUNK_SIZE - 1) / CHUNK_SIZE ))

# ==============================================================================
# 3단계: Chunk 단위 쉘 스크립트 스캔 및 DB 적재
# ==============================================================================
GLOBAL_PROCESSED=0
RESULT_COUNT=0
START_TIME=$(date +%s)
LAST_PROCESSED_ID=$LAST_ID
TOTAL_INSERT_CNT=0

for (( chunk_idx=1; chunk_idx<=TOTAL_CHUNKS; chunk_idx++ )); do
    LOG_QUERY="SELECT id, LOWER(file_ext), REPLACE(REPLACE(TO_BASE64(file_name), CHAR(10), ''), CHAR(13), ''), IF(file_content IS NULL, 'NULL', REPLACE(REPLACE(TO_BASE64(file_content), CHAR(10), ''), CHAR(13), '')) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN (${sql_in_clause}) AND id > ${LAST_PROCESSED_ID} ORDER BY id LIMIT ${CHUNK_SIZE}"
    ca_db --batch --skip-column-names --raw -e "$LOG_QUERY" > "$LOG_FILE" || exit 1
    
    CHUNK_FILES=$(wc -l < "$LOG_FILE" | tr -d '[:space:]')
    if (( CHUNK_FILES == 0 )); then break; fi

    CHUNK_PROCESSED=0
    while IFS=$'\t' read -r log_id file_ext filename_b64 content_b64; do
        [[ -n "$log_id" ]] || continue
        LAST_PROCESSED_ID="$log_id"
        ((CHUNK_PROCESSED += 1))
        ((GLOBAL_PROCESSED += 1))

        if (( CHUNK_PROCESSED % 10 == 0 || CHUNK_PROCESSED == CHUNK_FILES )); then
            NOW=$(date +%s); ELAPSED=$((NOW - START_TIME)); (( ELAPSED == 0 )) && ELAPSED=1
            SPEED=$(( GLOBAL_PROCESSED / ELAPSED )); (( SPEED == 0 )) && SPEED=1
            REMAINING_FILES=$(( TOTAL_TARGETS - GLOBAL_PROCESSED ))
            ETA_SEC=$(( REMAINING_FILES / SPEED ))
            PERCENT_GLOBAL=$(( GLOBAL_PROCESSED * 100 / TOTAL_TARGETS ))
            PERCENT_CHUNK=$(( CHUNK_PROCESSED * 100 / CHUNK_FILES ))
            printf -v ELAPSED_STR '%02d:%02d:%02d' $((ELAPSED/3600)) $(( (ELAPSED%3600)/60 )) $((ELAPSED%60))
            printf -v ETA_STR '%02d:%02d:%02d' $((ETA_SEC/3600)) $(( (ETA_SEC%3600)/60 )) $((ETA_SEC%60))
            printf '\r[전체 %2d/%2d: %3d%%] [현재블록: %3d%%] (%4d/%4d) | 추출: %d건 | 속도: %d개/초 | 경과: %s | 잔여: %s' \
                "$chunk_idx" "$TOTAL_CHUNKS" "$PERCENT_GLOBAL" "$PERCENT_CHUNK" "$CHUNK_PROCESSED" "$CHUNK_FILES" "$RESULT_COUNT" "$SPEED" "$ELAPSED_STR" "$ETA_STR"
        fi

        if [[ "$content_b64" == "NULL" ]]; then echo "$log_id" > "$CA_STATE_FILE"; continue; fi
        printf '%s' "$content_b64" | base64 -d > "$PARSED_FILE" 2>/dev/null || continue

        # 단어 경계 기반으로 C프로그램(Base name) 호출 추출
        parsed_c_calls="$(awk -v regex="$MASTER_REGEX" '
        BEGIN { IGNORECASE = 1; }
        FNR == NR { gsub(/^[ \t\r]+|[ \t\r]+$/, "", $0); if ($0 != "") master[toupper($0)] = 1; next }
        { 
            line = $0; 
            while (match(line, regex)) { 
                val = substr(line, RSTART, RLENGTH); 
                # 주변의 기호 잘라내기 (순수 프로그램명만 남김)
                gsub(/[^A-Za-z0-9_]/, "", val); 
                key = toupper(val); 
                if ((key in master) && !(key in seen)) { 
                    seen[key] = 1; 
                    print val; 
                } 
                line = substr(line, RSTART + RLENGTH) 
            } 
        }' "$C_MASTER_FILE" "$PARSED_FILE")"

        if [[ -z "$parsed_c_calls" ]]; then echo "$log_id" > "$CA_STATE_FILE"; continue; fi

        file_sql_buffer=""
        insert_cnt=0

        while IFS= read -r ref_target; do
            [[ -n "$ref_target" ]] || continue
            target_sql="$(sql_escape "$ref_target")"
            type_sql="'c_call'"
            
            file_sql_buffer+="INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, match_key, synced_at) "
            file_sql_buffer+="SELECT ${log_id}, ${target_sql}, ${type_sql}, ${target_sql}, NOW() FROM DUAL "
            file_sql_buffer+="WHERE NOT EXISTS (SELECT 1 FROM rsync_terastream_deps WHERE log_id = ${log_id} AND ref_target = ${target_sql} AND ref_type = ${type_sql});\n"
            
            ((insert_cnt += 1))
            ((RESULT_COUNT += 1))
            ((TOTAL_INSERT_CNT += 1))

            if (( insert_cnt >= 500 )); then 
                printf '%b' "$file_sql_buffer" >> "$CA_SQL_FILE"
                file_sql_buffer=""
                insert_cnt=0 
            fi
        done <<< "$parsed_c_calls"

        if [[ -n "$file_sql_buffer" ]]; then 
            printf '%b' "$file_sql_buffer" >> "$CA_SQL_FILE"
        fi
        
        echo "$log_id" > "$CA_STATE_FILE"

        if (( TOTAL_INSERT_CNT >= 2000 )); then
            printf 'COMMIT;\n' >> "$CA_SQL_FILE"
            ca_execute_sql_file "$CA_SQL_FILE" "KEEP_STATE" || exit 1
            printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
            TOTAL_INSERT_CNT=0
        fi
    done < "$LOG_FILE"
    printf '\n'
done

if (( TOTAL_INSERT_CNT > 0 )); then
    printf 'COMMIT;\n' >> "$CA_SQL_FILE"
    ca_execute_sql_file "$CA_SQL_FILE" "DELETE_STATE" || exit 1
else
    rm -f "$CA_SQL_FILE"; [[ -f "$CA_STATE_FILE" ]] && rm -f "$CA_STATE_FILE"
fi

ca_info "C프로그램 호출 파싱 완료"
