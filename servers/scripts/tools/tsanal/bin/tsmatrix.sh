#!/bin/bash
# ==============================================================================
# Script Name : tsmatrix.sh
# Description : All Tables to TS Programs Mapping Pipeline (Robust Matching Version)
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
CONF_FILE="${BASE_DIR}/config/tsmatrix.conf"
OUT_DIR="${BASE_DIR}/logs"
mkdir -p "$OUT_DIR"

if [ -f "$CONF_FILE" ]; then
    source "$CONF_FILE"
else
    echo "[ERROR] Configuration file missing: $CONF_FILE" >&2
    exit 1
fi

if [ -z "$TABLE_PREFIX_PATTERN" ]; then
    echo "[ERROR] TABLE_PREFIX_PATTERN is not defined in $CONF_FILE." >&2
    exit 1
fi

TARGET_DIR="${1:-${DEFAULT_TARGET_DIR:-.}}"

if [ ! -d "$TARGET_DIR" ]; then
    echo "[ERROR] Directory '$TARGET_DIR' does not exist." >&2
    exit 1
fi

PATTERN="$TABLE_PREFIX_PATTERN"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
OUT_FILE="${OUT_DIR}/tsmatrix_result_${TIMESTAMP}.csv"
CSV_DELIMITER=","

TMP_FILE_LIST=$(mktemp)
TMP_RAW=$(mktemp)
TMP_SQL_CALLS=$(mktemp)

find "$TARGET_DIR" -type f \( -name "*.ts" -o -name "*.sql" \) > "$TMP_FILE_LIST"
TOTAL_FILES=$(wc -l < "$TMP_FILE_LIST")

if [ "$TOTAL_FILES" -eq 0 ]; then
    echo "[WARN] No .ts or .sql files found in '$TARGET_DIR'." >&2
    rm -f "$TMP_FILE_LIST" "$TMP_RAW" "$TMP_SQL_CALLS"
    exit 0
fi

echo "[INFO] Target Directory : $TARGET_DIR" >&2
echo "[INFO] Table Regex      : $PATTERN" >&2
echo "[INFO] Found $TOTAL_FILES files. Building Table-Program Matrix..." >&2
echo "--------------------------------------------------------------------------------" >&2

HEADER="TABLE_NAME${CSV_DELIMITER}TS_PROGRAM_PATH${CSV_DELIMITER}MATCH_TYPE${CSV_DELIMITER}MATCHED_SQL_PATH"
printf '\xEF\xBB\xBF%s\n' "$HEADER" > "$OUT_FILE"

CURRENT=0

while IFS= read -r filepath; do
    CURRENT=$((CURRENT + 1))
    
    PERCENT=$(( CURRENT * 100 / TOTAL_FILES ))
    FILLED=$(( PERCENT * 40 / 100 ))
    UNFILLED=$(( 40 - FILLED ))
    BAR=$(printf "%0.s#" $(seq 1 $FILLED 2>/dev/null))
    SPACE=$(printf "%0.s-" $(seq 1 $UNFILLED 2>/dev/null))
    
    printf "\r[PROGRESS] [%-40s] %3d%% (%d/%d)\033[K" "$BAR$SPACE" "$PERCENT" "$CURRENT" "$TOTAL_FILES" >&2

    # 정규식에 매칭되는 문자열만 순수하게 잘라내어 [파일경로<TAB>테이블명] 구조로 저장
    grep -E -i -o "$PATTERN" "$filepath" 2>/dev/null | tr -d '\r' | while read -r tbl; do
        if [ -n "$tbl" ]; then
            printf "%s\t%s\n" "$filepath" "$tbl" >> "$TMP_RAW"
        fi
    done
    
    # .ts 파일 내의 .sql 호출 구문 추출 [TS파일경로<TAB>SQL파일명]
    if [[ "$filepath" == *.ts ]]; then
        grep -E -i -o "[a-zA-Z0-9_]+\.sql" "$filepath" 2>/dev/null | tr -d '\r' | while read -r sql; do
            if [ -n "$sql" ]; then
                printf "%s\t%s\n" "$filepath" "$sql" >> "$TMP_SQL_CALLS"
            fi
        done
    fi
done < "$TMP_FILE_LIST"

echo "" >&2

awk -F'\t' -v delim="$CSV_DELIMITER" -v sql_calls="$TMP_SQL_CALLS" '
BEGIN {
    while ((getline line < sql_calls) > 0) {
        split(line, arr, "\t")
        ts_path = arr[1]
        sql_name = arr[2]
        gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", ts_path)
        gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", sql_name)
        if (sql_name != "") {
            parent_ts[sql_name] = (parent_ts[sql_name] == "" ? ts_path : parent_ts[sql_name] "||" ts_path)
        }
    }
    close(sql_calls)
}
{
    file_path = $1
    table_name = toupper($2)
    gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", file_path)
    gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", table_name)
    
    if (file_path != "" && table_name != "") {
        if (file_path ~ /\.ts$/) {
            print table_name delim file_path delim "DIRECT_TS_MATCH" delim "-"
        } else if (file_path ~ /\.sql$/) {
            n = split(file_path, path_parts, "/")
            sql_filename = path_parts[n]
            
            if (sql_filename in parent_ts) {
                split(parent_ts[sql_filename], p_arr, "||")
                for (i in p_arr) {
                    print table_name delim p_arr[i] delim "INDIRECT_SQL_MATCH" delim file_path
                }
            } else {
                print table_name delim "-" delim "ORPHAN_SQL_MATCH" delim file_path
            }
        }
    }
}
' "$TMP_RAW" | sort -u >> "$OUT_FILE"

rm -f "$TMP_FILE_LIST" "$TMP_RAW" "$TMP_SQL_CALLS"

echo "--------------------------------------------------------------------------------" >&2
echo "[OK] Matrix Pipeline Completed." >&2
echo "[INFO] Result CSV saved to: $OUT_FILE" >&2
