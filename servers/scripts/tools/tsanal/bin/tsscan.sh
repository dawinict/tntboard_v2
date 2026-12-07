#!/bin/bash
# ==============================================================================
# Script Name : tsscan.sh
# Description : Target Keyword & Function Line Scanner (Pro Version - Encoding Safe)
# Usage       : ./tsscan.sh [-k "KEYWORDS"] [-e "EXTENSIONS"] [-o "OUT_PATH"] [TARGET_DIR]
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
CONF_FILE="${BASE_DIR}/config/tsscan.conf"
AWK_FILE="${SCRIPT_DIR}/tsscan.awk"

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

OUT_DIR="${DEFAULT_OUT_DIR:-${BASE_DIR}/logs}"
mkdir -p "$OUT_DIR"

CLI_KW=""
CLI_EXT=""
CLI_OUT=""

usage() {
    echo "Usage: $0 [-k \"KEYWORDS\"] [-e \"EXTENSIONS\"] [-o \"OUT_FILE_PATH\"] [target_directory]" >&2
    exit 1
}

while getopts "k:e:o:h" opt; do
  case ${opt} in
    k ) CLI_KW="$OPTARG" ;;
    e ) CLI_EXT="$OPTARG" ;;
    o ) CLI_OUT="$OPTARG" ;;
    h ) usage ;;
    * ) usage ;;
  esac
done
shift $((OPTIND -1))

TARGET_DIR="${1:-${DEFAULT_TARGET_DIR:-.}}"
SCAN_KW="${CLI_KW:-$TARGET_KEYWORDS}"
SCAN_EXT="${CLI_EXT:-$TARGET_EXTENSIONS}"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
if [ -n "$CLI_OUT" ]; then
    OUT_FILE="$CLI_OUT"
    mkdir -p "$(dirname "$OUT_FILE")"
else
    OUT_FILE="${OUT_DIR}/tsscan_result_${TIMESTAMP}.csv"
fi

EXEC_LOG="${OUT_DIR}/tsscan_execution_${TIMESTAMP}.log"

log() {
    local level="$1"
    local msg="$2"
    printf "[%s] [%s] %s\n" "$(date '+%Y-%m-%d %H:%M:%S')" "$level" "$msg" >> "$EXEC_LOG"
}

# 바이트 단위 인코딩 판별 및 UTF-8 안전 변환 (Linux/AIX EUC-KR 파일명 대응)
to_utf8() {
    local str="$1"
    if LC_ALL=C printf '%s' "$str" | iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; then
        printf '%s' "$str"
    else
        LC_ALL=C printf '%s' "$str" | iconv -f CP949 -t UTF-8 2>/dev/null || \
        LC_ALL=C printf '%s' "$str" | iconv -f EUC-KR -t UTF-8 2>/dev/null || \
        printf '%s' "$str"
    fi
}

if [ ! -d "$TARGET_DIR" ]; then
    echo "[ERROR] Directory '$TARGET_DIR' does not exist." >&2
    exit 1
fi

TARGET_DIR="$(cd "$TARGET_DIR" && pwd)"

IFS='|' read -r -a EXT_ARR <<< "$SCAN_EXT"
FIND_EXPR=()
for i in "${!EXT_ARR[@]}"; do
    if [ $i -gt 0 ]; then
        FIND_EXPR+=("-o")
    fi
    FIND_EXPR+=("-name" "*.${EXT_ARR[$i]}")
done

TOTAL_FILES=$(LC_ALL=C find "$TARGET_DIR" -type f \( "${FIND_EXPR[@]}" \) | wc -l)

if [ "$TOTAL_FILES" -eq 0 ]; then
    echo "[WARN] No matching files (${SCAN_EXT}) found in '$TARGET_DIR'." >&2
    exit 0
fi

echo "[INFO] Target Directory : $TARGET_DIR" >&2
echo "[INFO] Scan Keywords    : $SCAN_KW" >&2
echo "[INFO] Found $TOTAL_FILES file(s). Processing scan..." >&2
echo "--------------------------------------------------------------------------------" >&2

HEADER="JOB_NAME${CSV_DELIMITER}FILE_PATH${CSV_DELIMITER}LINE_NO${CSV_DELIMITER}ASIS_SOURCE_CODE${CSV_DELIMITER}TOBE_GUIDE"
printf '\xEF\xBB\xBF%s\n' "$HEADER" > "$OUT_FILE"

CURRENT=0

LC_ALL=C find "$TARGET_DIR" -type f \( "${FIND_EXPR[@]}" \) | while IFS= read -r filepath; do
    CURRENT=$((CURRENT + 1))
    
    utf8_filepath=$(to_utf8 "$filepath")
    utf8_filename=$(basename "$utf8_filepath")
    utf8_job_name="${utf8_filename%.*}"

    log "INFO" "Scanning ($CURRENT/$TOTAL_FILES): $utf8_filepath"

    PERCENT=$(( CURRENT * 100 / TOTAL_FILES ))
    FILLED=$(( PERCENT * 40 / 100 ))
    UNFILLED=$(( 40 - FILLED ))
    BAR=$(printf "%0.s#" $(seq 1 $FILLED 2>/dev/null))
    SPACE=$(printf "%0.s-" $(seq 1 $UNFILLED 2>/dev/null))
    
    printf "\r[PROGRESS] [%-40s] %3d%% (%d/%d)\033[K" "$BAR$SPACE" "$PERCENT" "$CURRENT" "$TOTAL_FILES" >&2

    {
        if LC_ALL=C iconv -f UTF-8 -t UTF-8 "$filepath" >/dev/null 2>&1; then
            cat "$filepath"
        else
            LC_ALL=C iconv -f CP949 -t UTF-8 "$filepath" 2>/dev/null || \
            LC_ALL=C iconv -f EUC-KR -t UTF-8 "$filepath" 2>/dev/null || \
            cat "$filepath"
        fi
    } | awk -f "$AWK_FILE" \
        -v target_kw="$SCAN_KW" \
        -v delim="$CSV_DELIMITER" | while IFS= read -r line; do
            printf "%s\n" "${utf8_job_name}${CSV_DELIMITER}${utf8_filepath}${CSV_DELIMITER}${line}${CSV_DELIMITER}" >> "$OUT_FILE"
        done
done

echo "" >&2
echo "--------------------------------------------------------------------------------" >&2
echo "[OK] Scan Completed: $TOTAL_FILES files processed." >&2
echo "[INFO] Result CSV saved to: $OUT_FILE" >&2
