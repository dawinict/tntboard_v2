#!/bin/bash
# ==============================================================================
# Script Name : tstrace.sh
# Description : TeraStream Reverse Dependency Tracer (역방향 영향도 추적기)
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
CONF_FILE="${BASE_DIR}/config/tstrace.conf"
OUT_DIR="${BASE_DIR}/logs"
mkdir -p "$OUT_DIR"

if [ -f "$CONF_FILE" ]; then
    source "$CONF_FILE"
else
    echo "[ERROR] Configuration file missing: $CONF_FILE" >&2
    exit 1
fi

CLI_KW=""
CSV_DELIMITER=","

while getopts "k:h" opt; do
  case ${opt} in
    k ) CLI_KW="$OPTARG" ;;
    h ) echo "Usage: $0 -k \"KEYWORD\" [target_directory]" >&2; exit 0 ;;
    * ) echo "Usage: $0 -k \"KEYWORD\" [target_directory]" >&2; exit 1 ;;
  esac
done
shift $((OPTIND -1))

TARGET_DIR="${1:-${DEFAULT_TARGET_DIR:-.}}"

if [ -z "$CLI_KW" ]; then
    echo "[ERROR] Keyword is required. Use -k option." >&2
    echo "Example: ./tstrace.sh -k \"TRUNCATE TABLE\"" >&2
    exit 1
fi

if [ ! -d "$TARGET_DIR" ]; then
    echo "[ERROR] Directory '$TARGET_DIR' does not exist." >&2
    exit 1
fi

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
OUT_FILE="${OUT_DIR}/tstrace_result_${TIMESTAMP}.csv"

echo "[INFO] Target Directory : $TARGET_DIR" >&2
echo "[INFO] Search Keyword   : $CLI_KW" >&2
echo "--------------------------------------------------------------------------------" >&2

HEADER="TS_PROGRAM_PATH${CSV_DELIMITER}MATCH_TYPE${CSV_DELIMITER}MATCHED_SQL_PATH"
printf '\xEF\xBB\xBF%s\n' "$HEADER" > "$OUT_FILE"

TMP_TS=$(mktemp)
TMP_SQL=$(mktemp)

find "$TARGET_DIR" -type f -name "*.ts" -exec grep -il "$CLI_KW" {} + > "$TMP_TS" 2>/dev/null

while IFS= read -r ts_file; do
    if [ -n "$ts_file" ]; then
        printf "%s\n" "${ts_file}${CSV_DELIMITER}DIRECT_TS_MATCH${CSV_DELIMITER}-" >> "$OUT_FILE"
    fi
done < "$TMP_TS"

find "$TARGET_DIR" -type f -name "*.sql" -exec grep -il "$CLI_KW" {} + > "$TMP_SQL" 2>/dev/null

while IFS= read -r sql_file; do
    if [ -n "$sql_file" ]; then
        sql_name=$(basename "$sql_file")
        
        find "$TARGET_DIR" -type f -name "*.ts" -exec grep -l "$sql_name" {} + | while IFS= read -r parent_ts; do
            if [ -n "$parent_ts" ]; then
                printf "%s\n" "${parent_ts}${CSV_DELIMITER}INDIRECT_SQL_MATCH${CSV_DELIMITER}${sql_file}" >> "$OUT_FILE"
            fi
        done
    fi
done < "$TMP_SQL"

FINAL_TMP=$(mktemp)
head -n 1 "$OUT_FILE" > "$FINAL_TMP"
tail -n +2 "$OUT_FILE" | sort -u >> "$FINAL_TMP"
mv "$FINAL_TMP" "$OUT_FILE"

rm -f "$TMP_TS" "$TMP_SQL"

echo "[OK] Trace Completed." >&2
echo "[INFO] Result CSV saved to: $OUT_FILE" >&2
