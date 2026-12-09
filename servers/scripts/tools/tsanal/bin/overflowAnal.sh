#!/bin/bash
# ==============================================================================
# Script Name : overflowAnal.sh
# Description : Post-tsscan DML Target Table & Column Mapper for Overflow Check
# Usage       : ./bin/overflowAnal.sh [-k "KEYWORDS"] [-s "SRC_DIR"] [-o "OUT_FILE"] [TSSCAN_CSV]
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
CONF_FILE="${BASE_DIR}/config/overflowAnal.conf"
AWK_FILE="${SCRIPT_DIR}/overflowAnal.awk"

if [ -f "$CONF_FILE" ]; then
    source "$CONF_FILE"
else
    echo "[ERROR] Configuration file missing: $CONF_FILE" >&2
    exit 1
fi

if [ ! -f "$AWK_FILE" ]; then
    echo "[ERROR] AWK engine file missing: $AWK_FILE" >&2
    exit 1
fi

LOG_DIR="${DEFAULT_LOG_DIR:-${BASE_DIR}/logs}"
mkdir -p "$LOG_DIR"

CLI_KW=""
CLI_SRC=""
CLI_OUT=""

usage() {
    echo "Usage: $0 [-k \"KEYWORDS\"] [-s \"FALLBACK_SRC_DIR\"] [-o \"OUT_FILE\"] [tsscan_result.csv]" >&2
    echo "  * If [tsscan_result.csv] is omitted, the latest tsscan_result_* file in logs/ is used." >&2
    exit 1
}

while getopts "k:s:o:h" opt; do
  case ${opt} in
    k ) CLI_KW="$OPTARG" ;;
    s ) CLI_SRC="$OPTARG" ;;
    o ) CLI_OUT="$OPTARG" ;;
    h ) usage ;;
    * ) usage ;;
  esac
done
shift $((OPTIND - 1))

INPUT_CSV="$1"
if [ -z "$INPUT_CSV" ]; then
    INPUT_CSV=$(ls -1t "${LOG_DIR}"/tsscan_result_*.* 2>/dev/null | head -n 1)
    if [ -z "$INPUT_CSV" ]; then
        echo "[ERROR] No tsscan_result file found in '$LOG_DIR'. Please provide an input CSV path." >&2
        exit 1
    fi
fi

if [ ! -f "$INPUT_CSV" ]; then
    echo "[ERROR] Input file does not exist: $INPUT_CSV" >&2
    exit 1
fi

TARGET_KW="${CLI_KW:-${ANALYZE_KEYWORDS:-CAST|CONVERT}}"
SRC_FALLBACK="${CLI_SRC:-${FALLBACK_SRC_DIR:-.}}"
OUT_EXT="${outputFileExtnd:-csv}"
DELIM="${CSV_DELIMITER:-,}"
INC_NON_DML="${INCLUDE_NON_DML:-Y}"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
if [ -n "$CLI_OUT" ]; then
    OUT_FILE="$CLI_OUT"
    mkdir -p "$(dirname "$OUT_FILE")"
else
    OUT_FILE="${LOG_DIR}/overflowAnal_result_${TIMESTAMP}.${OUT_EXT}"
fi
EXEC_LOG="${LOG_DIR}/overflowAnal_execution_${TIMESTAMP}.log"

TMP_TARGETS=$(mktemp)
TMP_CACHE=$(mktemp)

tr -d '\r' < "$INPUT_CSV" | awk -v kw="$TARGET_KW" -v delim="$DELIM" '
BEGIN {
    kw_reg = "(^|[^a-zA-Z0-9_])(" tolower(kw) ")([^a-zA-Z0-9_]|$)"
}
{
    line = $0
    if (NR == 1) {
        sub(/^\xef\xbb\xbf/, "", line)
        if (line ~ /^JOB_NAME/) next
    }

    p1 = index(line, delim)
    if (p1 == 0) next
    job = substr(line, 1, p1 - 1)
    rest1 = substr(line, p1 + length(delim))

    p2 = index(rest1, delim)
    if (p2 == 0) next
    fpath = substr(rest1, 1, p2 - 1)
    rest2 = substr(rest1, p2 + length(delim))

    p3 = index(rest2, delim)
    if (p3 == 0) next
    lno = substr(rest2, 1, p3 - 1)
    code_part = substr(rest2, p3 + length(delim))

    # tsscan 마지막 빈 컬럼(TOBE_GUIDE) 및 양끝 쌍따옴표 제거
    if (substr(code_part, length(code_part) - length(delim) + 1) == delim) {
        code_part = substr(code_part, 1, length(code_part) - length(delim))
    }
    gsub(/^"|"$/, "", job)
    gsub(/^"|"$/, "", fpath)
    gsub(/^"|"$/, "", lno)
    sub(/^"/, "", code_part)
    sub(/"$/, "", code_part)
    gsub(/""/, "\"", code_part)

    if (lno ~ /^[0-9]+$/ && match(tolower(code_part), kw_reg)) {
        print job "\t" fpath "\t" lno "\t" code_part
    }
}
' > "$TMP_TARGETS"

TOTAL_ROWS=$(wc -l < "$TMP_TARGETS" | tr -d ' ')
if [ "$TOTAL_ROWS" -eq 0 ]; then
    echo "[WARN] No matching rows for keywords ($TARGET_KW) in '$INPUT_CSV'." >&2
    rm -f "$TMP_TARGETS" "$TMP_CACHE"
    exit 0
fi

echo "[INFO] Input Scan File  : $INPUT_CSV" | tee -a "$EXEC_LOG" >&2
echo "[INFO] Analyze Keywords : $TARGET_KW" | tee -a "$EXEC_LOG" >&2
echo "[INFO] Matched Targets  : $TOTAL_ROWS row(s)" | tee -a "$EXEC_LOG" >&2
echo "--------------------------------------------------------------------------------" >&2

resolve_source_file() {
    local raw_p="$1"
    if [ -f "$raw_p" ]; then
        printf '%s' "$raw_p"
        return 0
    fi
    local base_name
    base_name="$(basename "$raw_p")"
    if [ -d "$SRC_FALLBACK" ]; then
        if [ -f "${SRC_FALLBACK}/${base_name}" ]; then
            printf '%s' "${SRC_FALLBACK}/${base_name}"
            return 0
        fi
        local found
        found=$(find "$SRC_FALLBACK" -type f -name "$base_name" 2>/dev/null | head -n 1)
        if [ -n "$found" ] && [ -f "$found" ]; then
            printf '%s' "$found"
            return 0
        fi
    fi
    return 1
}

read_utf8_stream() {
    local f="$1"
    if LC_ALL=C iconv -f UTF-8 -t UTF-8 "$f" >/dev/null 2>&1; then
        cat "$f"
    else
        LC_ALL=C iconv -f CP949 -t UTF-8 "$f" 2>/dev/null || \
        LC_ALL=C iconv -f EUC-KR -t UTF-8 "$f" 2>/dev/null || \
        cat "$f"
    fi
}

UNIQUE_FILES=$(cut -f2 "$TMP_TARGETS" | awk '!seen[$0]++')
TOTAL_FILES=$(printf "%s\n" "$UNIQUE_FILES" | grep -c . || true)
CUR_FILE=0

while IFS= read -r raw_fpath; do
    [ -z "$raw_fpath" ] && continue
    CUR_FILE=$((CUR_FILE + 1))

    PERCENT=$(( CUR_FILE * 100 / TOTAL_FILES ))
    FILLED=$(( PERCENT * 40 / 100 ))
    UNFILLED=$(( 40 - FILLED ))
    BAR=$(printf "%0.s#" $(seq 1 $FILLED 2>/dev/null))
    SPACE=$(printf "%0.s-" $(seq 1 $UNFILLED 2>/dev/null))
    printf "\r[PROGRESS] [%-40s] %3d%% (%d/%d files)\033[K" "$BAR$SPACE" "$PERCENT" "$CUR_FILE" "$TOTAL_FILES" >&2

    LINE_LIST=$(awk -F'\t' -v fp="$raw_fpath" '$2 == fp { lines = (lines == "" ? $3 : lines "|" $3) } END { print lines }' "$TMP_TARGETS")

    REAL_FILE=$(resolve_source_file "$raw_fpath" || true)
    if [ -z "$REAL_FILE" ]; then
        IFS='|' read -r -a L_ARR <<< "$LINE_LIST"
        for l in "${L_ARR[@]}"; do
            printf "%s\t%s\tFILE_NOT_FOUND\t파일없음\t확인필요(원본경로확인)\t-\t-\n" "$raw_fpath" "$l" >> "$TMP_CACHE"
        done
        continue
    fi

    read_utf8_stream "$REAL_FILE" | awk -f "$AWK_FILE" -v target_lines_str="$LINE_LIST" -v kw_reg="$TARGET_KW" | while IFS= read -r awk_out; do
        printf "%s\t%s\n" "$raw_fpath" "$awk_out" >> "$TMP_CACHE"
    done
done <<< "$UNIQUE_FILES"

echo "" >&2

HEADER="JOB_NAME${DELIM}FILE_PATH${DELIM}LINE_NO${DELIM}DML_TYPE${DELIM}TARGET_TABLE${DELIM}TARGET_COLUMN${DELIM}SELECT_ORDER${DELIM}CAST_TYPE${DELIM}ASIS_SOURCE_CODE${DELIM}DICT_CHECK_NOTE"
printf '\xEF\xBB\xBF%s\n' "$HEADER" > "$OUT_FILE"

awk -F'\t' -v delim="$DELIM" -v cache_file="$TMP_CACHE" -v inc_non="$INC_NON_DML" '
function csv_q(s) {
    gsub(/"/, "\"\"", s)
    return "\"" s "\""
}
BEGIN {
    while ((getline line < cache_file) > 0) {
        split(line, a, "\t")
        key = a[1] SUBSEP a[2]
        map_dml[key]  = a[3]
        map_tbl[key]  = a[4]
        map_col[key]  = a[5]
        map_ord[key]  = a[6]
        map_type[key] = a[7]
    }
    close(cache_file)
}
{
    job = $1; fp = $2; lno = $3; code = $4
    key = fp SUBSEP lno
    dml  = (key in map_dml)  ? map_dml[key]  : "UNKNOWN"
    tbl  = (key in map_tbl)  ? map_tbl[key]  : "확인필요"
    col  = (key in map_col)  ? map_col[key]  : "확인필요"
    ord  = (key in map_ord)  ? map_ord[key]  : "-"
    ctyp = (key in map_type) ? map_type[key] : "-"

    if (inc_non == "N" && (dml == "SELECT_ONLY" || dml == "CONDITION_ONLY")) {
        next
    }

    print csv_q(job) delim csv_q(fp) delim lno delim csv_q(dml) delim csv_q(tbl) delim csv_q(col) delim csv_q(ord) delim csv_q(ctyp) delim csv_q(code) delim "\"\""
}
' "$TMP_TARGETS" >> "$OUT_FILE"

rm -f "$TMP_TARGETS" "$TMP_CACHE"

echo "--------------------------------------------------------------------------------" >&2
echo "[OK] Overflow Target Analysis Completed." | tee -a "$EXEC_LOG" >&2
echo "[INFO] Result CSV saved to: $OUT_FILE" | tee -a "$EXEC_LOG" >&2
