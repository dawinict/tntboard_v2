#!/bin/bash

# ==============================================================================
# Universal DB Data Verification Engine (tsverify v1.2)
# Features:
#  1. Top 5 DB Support (Sybase, Oracle, PostgreSQL, MySQL/MariaDB, MSSQL)
#  2. 1-Scan Query Grouping for High Performance
#  3. Strict 1:1 Target Mapping (Prevents Row/Column Offset Issues)
#  4. DB Error Propagation into Result CSV (VERIFY_STATUS Column)
# ==============================================================================

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
BASE_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
LOG_DIR="$BASE_DIR/logs"

mkdir -p "$LOG_DIR"

# 외부(Wrapper)에서 환경변수(DB_TYPE)를 주입하지 않은 단독 실행 시에만 conf 파일 로드
if [ -z "$DB_TYPE" ]; then
    CONF_FILE="$BASE_DIR/config/tsverify.conf"
    if [ ! -f "$CONF_FILE" ]; then
        echo "[ERROR] Config file not found: $CONF_FILE"
        exit 1
    fi
    source "$CONF_FILE"
fi

TARGET_CSV="${1:-$DEFAULT_TARGET_CSV}"

if [ ! -f "$TARGET_CSV" ]; then
    echo "[ERROR] Target CSV file not found: $TARGET_CSV"
    exit 1
fi

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
EXEC_LOG="$LOG_DIR/tsverify_execution_${TIMESTAMP}.log"
QUERY_SQL="$LOG_DIR/tsverify_query_${TIMESTAMP}.sql"
RESULT_CSV="$LOG_DIR/tsverify_result_${TIMESTAMP}.csv"

log() {
    local level="$1"
    local msg="$2"
    echo "[$TIMESTAMP] [$level] $msg" | tee -a "$EXEC_LOG"
}

log "INFO" "=================================================="
log "INFO" "Universal DB Verification Engine v1.2 Started"
log "INFO" "Target DB Type : $DB_TYPE"
log "INFO" "Target CSV     : $TARGET_CSV"
log "INFO" "=================================================="

# 1. UTF-8 BOM Header for Excel Compatibility
printf '\xEF\xBB\xBF' > "$RESULT_CSV"
echo "TABLE_NAME,TARGET_COLUMN,ROW_COUNT,SUM_VALUE,VERIFY_STATUS" >> "$RESULT_CSV"

# 2. Parse Target List and Store Order
TMP_PAYLOAD="$LOG_DIR/tmp_payload_${TIMESTAMP}.sql"
TMP_TARGETS="$LOG_DIR/tmp_targets_${TIMESTAMP}.txt"
TMP_RAW_OUT="$LOG_DIR/tmp_raw_out_${TIMESTAMP}.txt"
TMP_ERR_OUT="$LOG_DIR/tmp_err_out_${TIMESTAMP}.txt"

rm -f "$TMP_PAYLOAD" "$TMP_TARGETS"

sed 's/\r$//' "$TARGET_CSV" | grep -v '^#' | grep -v '^SCHEMA_NAME' | while IFS=',' read -r col1 col2 col3 col4; do
    [ -z "$col1" ] && continue
    
    schema=$(echo "$col1" | xargs)
    table=$(echo "$col2" | xargs)
    full_tbl="${schema}.${table}"
    
    raw_cols=""
    if [ "$INPUT_CSV_FORMAT" -eq 3 ]; then
        raw_cols="$col3"
    elif [ "$INPUT_CSV_FORMAT" -eq 2 ]; then
        raw_cols="$col3"
    else
        raw_cols=$(echo "$col3|$col4" | sed 's/|*$//')
    fi
    
    cols=$(echo "$raw_cols" | tr ',' '|' | tr ';' '|' | xargs)
    
    if [ -n "$full_tbl" ] && [ -n "$cols" ]; then
        echo "${full_tbl}#${cols}" >> "$TMP_TARGETS"
    fi
done

case "$DB_TYPE" in
    1) # Sybase ASE
        IFS=$'\n'
        for line in $(cat "$TMP_TARGETS" 2>/dev/null); do
            tbl=$(echo "$line" | cut -d'#' -f1)
            cols=$(echo "$line" | cut -d'#' -f2)
            
            sum_exprs=""
            IFS='|' read -ra COL_ARR <<< "$cols"
            for c in "${COL_ARR[@]}"; do
                [ -n "$c" ] && sum_exprs="${sum_exprs}, isnull(sum(${c}), 0)"
            done
            echo "SELECT 'DATA_CHK', '${tbl}', '${cols}', count(*)${sum_exprs} FROM ${tbl};" >> "$TMP_PAYLOAD"
            echo "go" >> "$TMP_PAYLOAD"
        done
        ;;
    2) # Oracle
        IFS=$'\n'
        for line in $(cat "$TMP_TARGETS" 2>/dev/null); do
            tbl=$(echo "$line" | cut -d'#' -f1)
            cols=$(echo "$line" | cut -d'#' -f2)
            
            sum_exprs=""
            IFS='|' read -ra COL_ARR <<< "$cols"
            for c in "${COL_ARR[@]}"; do
                [ -n "$c" ] && sum_exprs="${sum_exprs}, NVL(sum(${c}), 0)"
            done
            echo "SELECT 'DATA_CHK' || ',' || '${tbl}' || ',' || '${cols}' || ',' || count(*)$(echo "$sum_exprs" | sed 's/, / || '\x27,\x27' || /g') FROM ${tbl};" >> "$TMP_PAYLOAD"
        done
        ;;
    3) # PostgreSQL
        IFS=$'\n'
        for line in $(cat "$TMP_TARGETS" 2>/dev/null); do
            tbl=$(echo "$line" | cut -d'#' -f1)
            cols=$(echo "$line" | cut -d'#' -f2)
            
            sum_exprs=""
            IFS='|' read -ra COL_ARR <<< "$cols"
            for c in "${COL_ARR[@]}"; do
                [ -n "$c" ] && sum_exprs="${sum_exprs}, COALESCE(sum(${c}), 0)"
            done
            echo "SELECT 'DATA_CHK', '${tbl}', '${cols}', count(*)${sum_exprs} FROM ${tbl};" >> "$TMP_PAYLOAD"
        done
        ;;
    4) # MySQL / MariaDB
        IFS=$'\n'
        for line in $(cat "$TMP_TARGETS" 2>/dev/null); do
            tbl=$(echo "$line" | cut -d'#' -f1)
            cols=$(echo "$line" | cut -d'#' -f2)
            
            sum_exprs=""
            IFS='|' read -ra COL_ARR <<< "$cols"
            for c in "${COL_ARR[@]}"; do
                [ -n "$c" ] && sum_exprs="${sum_exprs}, IFNULL(sum(${c}), 0)"
            done
            echo "SELECT 'DATA_CHK', '${tbl}', '${cols}', count(*)${sum_exprs} FROM ${tbl};" >> "$TMP_PAYLOAD"
        done
        ;;
    5) # MSSQL
        IFS=$'\n'
        for line in $(cat "$TMP_TARGETS" 2>/dev/null); do
            tbl=$(echo "$line" | cut -d'#' -f1)
            cols=$(echo "$line" | cut -d'#' -f2)
            
            sum_exprs=""
            IFS='|' read -ra COL_ARR <<< "$cols"
            for c in "${COL_ARR[@]}"; do
                [ -n "$c" ] && sum_exprs="${sum_exprs}, ISNULL(sum(${c}), 0)"
            done
            echo "SELECT 'DATA_CHK', '${tbl}', '${cols}', count(*)${sum_exprs} FROM ${tbl};" >> "$TMP_PAYLOAD"
            echo "GO" >> "$TMP_PAYLOAD"
        done
        ;;
esac

cp "$TMP_PAYLOAD" "$QUERY_SQL"
log "INFO" "Generated SQL Payload saved to $QUERY_SQL"

log "INFO" "Executing DB queries..."

case "$DB_TYPE" in
    1) # Sybase ASE
        isql -U "$SYB_USER" -P "$SYB_PASS" -S "$SYB_SERVER" -D "$SYB_DB" -i "$TMP_PAYLOAD" -s "," -w 4000 > "$TMP_RAW_OUT" 2> "$TMP_ERR_OUT"
        ;;
    2) # Oracle
        sqlplus -S "${ORA_USER}/${ORA_PASS}@//${ORA_HOST}:${ORA_PORT}/${ORA_SID}" @"$TMP_PAYLOAD" > "$TMP_RAW_OUT" 2> "$TMP_ERR_OUT"
        ;;
    3) # PostgreSQL
        PGPASSWORD="$PG_PASS" psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" -A -F "," -f "$TMP_PAYLOAD" > "$TMP_RAW_OUT" 2> "$TMP_ERR_OUT"
        ;;
    4) # MySQL / MariaDB
        mysql -h "$MY_HOST" -P "$MY_PORT" -u "$MY_USER" "-p${MY_PASS}" "$MY_DB" -B -N < "$TMP_PAYLOAD" > "$TMP_RAW_OUT" 2> "$TMP_ERR_OUT"
        ;;
    5) # MSSQL
        sqlcmd -S "$MS_HOST,$MS_PORT" -U "$MS_USER" -P "$MS_PASS" -d "$MS_DB" -i "$TMP_PAYLOAD" -s "," -W > "$TMP_RAW_OUT" 2> "$TMP_ERR_OUT"
        ;;
esac

awk -F'#' -v raw_out="$TMP_RAW_OUT" -v err_out="$TMP_ERR_OUT" '
BEGIN {
    while ((getline line < raw_out) > 0) {
        gsub(/\r/, "", line)
        if (line ~ /DATA_CHK/) {
            gsub(/\t/, ",", line)
            idx = index(line, "DATA_CHK")
            sub_line = substr(line, idx)
            
            n = split(sub_line, fields, ",")
            if (n >= 4) {
                tbl_name = trim(fields[2])
                cols_str = trim(fields[3])
                row_cnt  = trim(fields[4])
                
                success_tbl[tbl_name] = 1
                row_counts[tbl_name]  = row_cnt
                
                m = split(cols_str, col_arr, "|")
                for (i = 1; i <= m; i++) {
                    c_name = trim(col_arr[i])
                    val = trim(fields[4 + i])
                    if (val == "") val = "0"
                    sum_vals[tbl_name "#" c_name] = val
                }
            }
        }
    }
    close(raw_out)

    err_msg = ""
    raw_err = ""
    while ((getline eline < err_out) > 0) {
        gsub(/\r/, "", eline)
        gsub(/,/, " ", eline)
        tline = trim(eline)
        if (length(tline) > 0) {
            if (raw_err == "") raw_err = tline
            else raw_err = raw_err " | " tline

            if (tline ~ /ERROR|ORA-|Msg|FATAL|PLS-/i) {
                if (err_msg == "") err_msg = tline
                else err_msg = err_msg " | " tline
            }
        }
    }
    close(err_out)

    if (err_msg == "") {
        if (raw_err != "") err_msg = raw_err
        else err_msg = "ERROR: Query Execution Failed or Column Invalid"
    }
}

{
    tbl = $1
    cols_str = $2
    n = split(cols_str, col_arr, "|")
    
    if (success_tbl[tbl] == 1) {
        r_cnt = row_counts[tbl]
        for (i = 1; i <= n; i++) {
            c_name = col_arr[i]
            s_val = sum_vals[tbl "#" c_name]
            if (s_val == "") s_val = "0"
            print tbl "," c_name "," r_cnt "," s_val ",SUCCESS"
        }
    } else {
        for (i = 1; i <= n; i++) {
            c_name = col_arr[i]
            print tbl "," c_name ",-,-," err_msg
        }
    }
}

function trim(s) {
    sub(/^[ \t\r\n]+/, "", s)
    sub(/[ \t\r\n]+$/, "", s)
    return s;
}
' "$TMP_TARGETS" >> "$RESULT_CSV"

rm -f "$TMP_PAYLOAD" "$TMP_TARGETS" "$TMP_RAW_OUT" "$TMP_ERR_OUT"

log "INFO" "Verification completed successfully."
log "INFO" "Result CSV saved: $RESULT_CSV"
