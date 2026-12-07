#!/bin/bash
# ==============================================================================
# Hardcoded Text Scanner Engine (kshell2bash Standard Pipeline & NUL-Byte Safe)
# ==============================================================================
set -eo pipefail

PRJ_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONF_FILE="${PRJ_ROOT}/config/hardcode_scan.conf"
RULE_FILE="${PRJ_ROOT}/rules/hardcode_patterns.rules"

TIMESTAMP=$(date "+%Y%m%d_%H%M%S")
export LOG_FILE="${PRJ_ROOT}/logs/hardcode_scan_${TIMESTAMP}.log"
REPORT_FILE="${PRJ_ROOT}/logs/hardcode_scan_report_${TIMESTAMP}.txt"

_ENV_LOG_LEVEL="${LOG_LEVEL}"
RAW_TARGET=""

for arg in "$@"; do
    if [ "$arg" == "-d" ] || [ "$arg" == "--debug" ]; then
        _ENV_LOG_LEVEL="DEBUG"
    elif [ -z "$RAW_TARGET" ]; then
        RAW_TARGET="$arg"
    fi
done

if [ -f "$CONF_FILE" ]; then source "$CONF_FILE"; fi
if [ -n "$_ENV_LOG_LEVEL" ]; then export LOG_LEVEL="$_ENV_LOG_LEVEL"; fi

source "${PRJ_ROOT}/bin/common_logger.sh"
set_uncaught_exception_handler

log_debug "Configuration loaded. Active Log Level: $LOG_LEVEL"

if [ -z "$RAW_TARGET" ]; then
    log_error "Usage: $0 [-d] <TARGET_DIRECTORY_PATH>" >&2
    exit 1
fi

TARGET_DIR="$(cd "$RAW_TARGET" 2>/dev/null && pwd)" || true
if [ -z "$TARGET_DIR" ] || [ ! -d "$TARGET_DIR" ]; then
    log_debug "Invalid target directory provided: $RAW_TARGET"
    throw_exception "ERR_SYS_0102" "$RAW_TARGET"
fi

log_info "Hardcoded Text Scanner Started"
log_info "Target Directory : $TARGET_DIR"

> "$REPORT_FILE"
TARGET_LIST_FILE="${REPORT_FILE}.targets"
> "$TARGET_LIST_FILE"

log_info "Scanning for target files (NUL-Byte Stream Mode)..."
log_debug "Extensions: [${TARGET_EXTS:-ALL}], Exclude: [${EXCLUDE_DIR_PATTERN:-NONE}]"

export TARGET_EXTS EXCLUDE_DIR_PATTERN CHECK_BINARY REQUIRE_SHEBANG
find -P "$TARGET_DIR" -type f -print0 | while IFS= read -r -d '' file; do
    if [[ -n "$EXCLUDE_DIR_PATTERN" ]] && [[ "$file" =~ $EXCLUDE_DIR_PATTERN ]]; then
        log_debug "Filtered out (Dir Pattern): $file"
        continue
    fi
    if [[ "$TARGET_EXTS" != "*" ]]; then
        ext="${file##*.}"
        if ! [[ " $TARGET_EXTS " == *" $ext "* ]]; then
            log_debug "Filtered out (Extension .$ext): $file"
            continue
        fi
    fi
    log_debug "File passed filter: $file"
    printf "%s\0" "$file" >> "$TARGET_LIST_FILE"
done

TARGET_COUNT=$(grep -z -c . "$TARGET_LIST_FILE" || true)
log_info "Total $TARGET_COUNT files passed filters. Starting Deep Scan..."

awk -v rule_file="$RULE_FILE" -v report_file="$REPORT_FILE" -v target_list="$TARGET_LIST_FILE" -v debug_mode="$DEBUG_MODE" -v log_level="$LOG_LEVEL" '
function trim(str) { gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", str); return str }
BEGIN {
    rule_cnt = 0
    is_debug = (debug_mode == "1" || toupper(log_level) == "DEBUG") ? 1 : 0
    while ((getline < rule_file) > 0) {
        if ($0 ~ /^#/ || trim($0) == "") continue
        tmp_rule = $0
        gsub(/\\\|/, "\001", tmp_rule)
        split(tmp_rule, arr, "|")
        id  = trim(arr[1])
        reg = trim(arr[2])
        gsub(/\001/, "|", reg) 
        if (id != "" && reg != "") {
            rule_cnt++
            rule_ids[rule_cnt] = id
            rule_regexes[rule_cnt] = reg
        }
    }
    close(rule_file)
    if (is_debug == 1) {
        printf "  [DBUG ][LOG] Loaded %d scan rules\n", rule_cnt > "/dev/stderr"
    }
    
    RS="\0"
    t_cnt = 0
    while ((getline f < target_list) > 0) { if (f != "") targets[++t_cnt] = f }
    close(target_list)
    
    RS="\n"
    processed_files = 0
    
    for (f_idx = 1; f_idx <= t_cnt; f_idx++) {
        tgt_file = targets[f_idx]
        processed_files++
        line_num = 0
        
        pct = (t_cnt > 0) ? (processed_files / t_cnt) * 100 : 100
        printf "\r  [PROC ][SCAN] [%d/%d] (%.1f%%) - %-40.40s\033[K", processed_files, t_cnt, pct, tgt_file > "/dev/stderr"

        while ((getline line < tgt_file) > 0) {
            line_num++
            gsub(/\r$/, "", line) 
            
            for (i = 1; i <= rule_cnt; i++) {
                r_id = rule_ids[i]
                r_reg = rule_regexes[i]
                search_str = line
                
                while (match(search_str, r_reg)) {
                    matched_text = substr(search_str, RSTART, RLENGTH)
                    printf "%s<|>%d<|>%s<|>%s<|>%s<|>\n", tgt_file, line_num, r_id, matched_text, line >> report_file
                    total_matches++
                    
                    step_len = (RLENGTH > 0) ? RLENGTH : 1
                    search_str = substr(search_str, RSTART + step_len)
                    if (length(search_str) == 0) break
                }
            }
        }
        close(tgt_file)
    }
    printf "\n" > "/dev/stderr"
    print (total_matches+0) "|" processed_files > (report_file ".cnt")
}' 

rm -f "$TARGET_LIST_FILE"
SCAN_RESULT=$(cat "${REPORT_FILE}.cnt" 2>/dev/null || echo "0|0")
rm -f "${REPORT_FILE}.cnt"

log_info "Scan Completed. Found ${SCAN_RESULT%|*} items across ${SCAN_RESULT#*|} files."
log_info "Report File : $REPORT_FILE"
