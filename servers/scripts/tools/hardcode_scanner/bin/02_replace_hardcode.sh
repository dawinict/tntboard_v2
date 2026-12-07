#!/bin/bash
# ==============================================================================
# Hardcoded Text Replacer Engine (kshell2bash Standard Pipeline)
# ==============================================================================
set -eo pipefail

PRJ_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONF_FILE="${PRJ_ROOT}/config/hardcode_scan.conf"

TIMESTAMP=$(date "+%Y%m%d_%H%M%S")
export LOG_FILE="${PRJ_ROOT}/logs/hardcode_replace_${TIMESTAMP}.log"

_ENV_LOG_LEVEL="${LOG_LEVEL}"
SRC_DIR=""
TGT_DIR=""
REPORT_FILE=""

for arg in "$@"; do
    if [ "$arg" == "-d" ] || [ "$arg" == "--debug" ]; then
        _ENV_LOG_LEVEL="DEBUG"
    elif [ -z "$SRC_DIR" ]; then
        SRC_DIR="$arg"
    elif [ -z "$TGT_DIR" ]; then
        TGT_DIR="$arg"
    elif [ -z "$REPORT_FILE" ]; then
        REPORT_FILE="$arg"
    fi
done

if [ -f "$CONF_FILE" ]; then source "$CONF_FILE"; fi
if [ -n "$_ENV_LOG_LEVEL" ]; then export LOG_LEVEL="$_ENV_LOG_LEVEL"; fi

source "${PRJ_ROOT}/bin/common_logger.sh"
set_uncaught_exception_handler

log_debug "Configuration loaded. Active Log Level: $LOG_LEVEL"

if [ -z "$SRC_DIR" ] || [ -z "$TGT_DIR" ]; then
    log_error "Usage: $0 [-d] <SRC_DIR> <TGT_DIR> [REPORT_FILE_PATH]" >&2
    exit 1
fi

SRC_DIR="$(cd "$SRC_DIR" 2>/dev/null && pwd)" || true
if [ -z "$SRC_DIR" ] || [ ! -d "$SRC_DIR" ]; then
    log_debug "Source directory validation failed: $SRC_DIR"
    throw_exception "ERR_SYS_0102" "$SRC_DIR"
fi

if [ -z "$REPORT_FILE" ]; then
    REPORT_FILE=$(ls -t "${PRJ_ROOT}"/logs/hardcode_scan_report_*.txt 2>/dev/null | head -n 1 || true)
    log_debug "Auto-detected latest report file: $REPORT_FILE"
fi

if [ -z "$REPORT_FILE" ] || [ ! -f "$REPORT_FILE" ]; then
    log_debug "Target report file not found or inaccessible."
    throw_exception "ERR_SYS_0101" "Report File Not Found"
fi

log_info "Hardcoded Text Replacer Started"
log_info "Report File : $REPORT_FILE"

mkdir -p "$TGT_DIR"
TGT_DIR="$(cd "$TGT_DIR" && pwd)"
log_debug "Target directory ready: $TGT_DIR"

awk -v src_dir="$SRC_DIR" -v tgt_dir="$TGT_DIR" -v report_file="$REPORT_FILE" -v debug_mode="$DEBUG_MODE" -v log_level="$LOG_LEVEL" '
function trim(str) { gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", str); return str }
BEGIN {
    is_debug = (debug_mode == "1" || toupper(log_level) == "DEBUG") ? 1 : 0
    FS = "<\\|>"
    rept_cnt = 0
    while ((getline < report_file) > 0) {
        if (NF < 6) continue
        f_path = trim($1)
        l_num  = trim($2) + 0
        old_t  = $4
        new_t  = $6
        
        if (new_t == "") {
            if (is_debug == 1) printf "  [DBUG ][LOG] Skip mapping - No To-Be value: Line %d in %s\n", l_num, f_path > "/dev/stderr"
            continue
        }
        
        rept_cnt++
        r_file[rept_cnt] = f_path
        r_line[rept_cnt] = l_num
        r_old[rept_cnt]  = old_t
        r_new[rept_cnt]  = new_t
    }
    close(report_file)
    
    if (is_debug == 1) printf "  [DBUG ][LOG] Valid replacement mappings loaded: %d\n", rept_cnt > "/dev/stderr"
    
    delete file_list
    f_cnt = 0
    for (i = 1; i <= rept_cnt; i++) {
        fp = r_file[i]
        if (!(fp in file_seen)) {
            file_seen[fp] = 1
            file_list[++f_cnt] = fp
        }
    }
    
    proc_cnt = 0
    skip_cnt = 0
    
    for (fc = 1; fc <= f_cnt; fc++) {
        cur_file = file_list[fc]
        
        rel_path = cur_file
        sub("^" src_dir "/", "", rel_path)
        out_file = tgt_dir "/" rel_path
        
        out_dir = out_file
        sub(/\/[^\/]+$/, "", out_dir)
        system("mkdir -p \"" out_dir "\"")
        
        pct = (f_cnt > 0) ? (fc / f_cnt) * 100 : 100
        printf "\r  [PROC ][REPL] [%d/%d] (%.1f%%) - %-40.40s\033[K", fc, f_cnt, pct, cur_file > "/dev/stderr"

        line_idx = 0
        delete line_buf
        while ((getline l_str < cur_file) > 0) {
            line_idx++
            line_buf[line_idx] = l_str
        }
        close(cur_file)
        
        for (i = 1; i <= rept_cnt; i++) {
            if (r_file[i] != cur_file) continue
            
            ln = r_line[i]
            ot = r_old[i]
            nt = r_new[i]
            if (nt == "[DELETE]") nt = ""
            
            orig_line = line_buf[ln]
            if (index(orig_line, ot) > 0) {
                sub(ot, nt, line_buf[ln])
                proc_cnt++
                if (is_debug == 1) printf "\n  [DBUG ][LOG] Replaced [%s] -> [%s] at line %d\n", ot, nt, ln > "/dev/stderr"
            } else {
                skip_cnt++
                if (is_debug == 1) printf "\n  [DBUG ][LOG] Skipped replacement (Original text missing/overlapped) at line %d\n", ln > "/dev/stderr"
            }
        }
        
        for (idx = 1; idx <= line_idx; idx++) {
            print line_buf[idx] > out_file
        }
        close(out_file)
    }
    printf "\n" > "/dev/stderr"
    print (proc_cnt+0) "|" (skip_cnt+0) > (report_file ".repl.cnt")
}'

REPL_RESULT=$(cat "${REPORT_FILE}.repl.cnt" 2>/dev/null || echo "0|0")
rm -f "${REPORT_FILE}.repl.cnt"

log_info "Replace Process Completed"
log_info "Processed : ${REPL_RESULT%|*}"
log_info "Skipped   : ${REPL_RESULT#*|}"
log_info "Output Dir: $TGT_DIR"
