#!/bin/bash
# ==============================================================================
# Script Name : 03_check_syntax.sh
# Description : 변환된 Bash 스크립트 문법 검사 (bash -n) 및 2번 장표(문맥+원문) 추출
# ==============================================================================
set -eo pipefail
SCRIPT_TAG="03"

source "$(dirname "$0")/common_logger.sh"
set_uncaught_exception_handler

SRC_DIR="$1"
TMP_DIR="$2"
REPORT_CSV="${3:-$BASE_DIR/logs/syntax_error_report_$(date +%Y%m%d_%H%M%S).dat}"

if [ -z "$TMP_DIR" ] || [ ! -d "$TMP_DIR" ]; then
    throw_exception ERR_SYS_0102 "$TMP_DIR"
fi

echo "▶ [PHASE 4] 2번 장표(문법 오류 및 원문 구문) 추출..."

mkdir -p "$(dirname "$REPORT_CSV")"
{
    printf '\xEF\xBB\xBF'
    echo "파일 경로,라인 번호,파일명,오류 내용,에러 원문 구문,Bash 에러 메시지,수정 가이드"
} > "$REPORT_CSV" 2>/dev/null || throw_exception ERR_CSV_0302 "$REPORT_CSV"

ABS_TMP="$(cd "$TMP_DIR" && pwd)"

read_utf8_stream() {
    local file="$1"
    if iconv -f UTF-8 -t UTF-8 "$file" >/dev/null 2>&1; then
        cat "$file"
    else
        iconv -f CP949 -t UTF-8 "$file" 2>/dev/null || cat "$file"
    fi
}

get_source_context() {
    local file="$1"
    local target_ln="$2"
    read_utf8_stream "$file" | awk -v ln="$target_ln" '
        NR >= (ln - 1) && NR <= (ln + 1) {
            gsub(/\r$/, "", $0)
            sub(/^[ \t]+/, "", $0)
            if ($0 != "") {
                prefix = (NR == ln) ? "▶[L" NR "] " : "[L" NR "] "
                out = (out == "") ? (prefix $0) : (out "  |  " prefix $0)
            }
        }
        NR > (ln + 1) { exit }
        END { print out }
    '
}

diagnose_eof_cause() {
    local file="$1"
    read_utf8_stream "$file" | awk '
        /^[ \t]*#/ { next }
        {
            gsub(/\r$/, "", $0)
            line_raw = $0
            sub(/^[ \t]+/, "", line_raw)

            # 따옴표 내부 텍스트를 비워서 문자열 안의 "if", "for" 오탐 원천 차단
             stripped = line_raw
            gsub(/"([^"\\]|\\.)*"/, "\"\"", stripped)
            gsub(/\047[^\047]*\047/, "\047\047", stripped)

            if (stripped ~ /(^|[;&|({][ \t]*)if[ \t]+/)                { open_if++;   last_if = "[L" NR "] " line_raw }
            if (stripped ~ /(^|[;&|({][ \t]*)fi([ \t;&|)}]|$)/)        { close_if++ }
            if (stripped ~ /(^|[;&|({][ \t]*)(for|while|until)[ \t]+/) { open_loop++; last_loop = "[L" NR "] " line_raw }
            if (stripped ~ /(^|[;&|({][ \t]*)done([ \t;&|)}]|$)/)      { close_loop++ }
            if (stripped ~ /(^|[;&|({][ \t]*)case[ \t]+/)              { open_case++; last_case = "[L" NR "] " line_raw }
            if (stripped ~ /(^|[;&|({][ \t]*)esac([ \t;&|)}]|$)/)      { close_case++ }
        }
        END {
            if (open_if > close_if)          print "[EOF 미종료 의심] " last_if "\t누락된 fi 키워드 또는 따옴표 확인"
            else if (open_loop > close_loop) print "[EOF 미종료 의심] " last_loop "\t누락된 done 키워드 확인"
            else if (open_case > close_case) print "[EOF 미종료 의심] " last_case "\t누락된 esac 키워드 확인"
            else                             print "[EOF 도달] 닫히지 않은 따옴표(\", \047) 또는 괄호({, () 의심\t열린 따옴표/Here-Doc 태그 종료 여부 확인"
        }
    '
}

get_fix_guide() {
    local err_msg="$1"
    local src_txt="$2"
    if [[ "$err_msg" == *"unexpected token \`('" ]] && [[ "$src_txt" == *"!("* || "$src_txt" == *"@("* || "$src_txt" == *"+("* ]]; then
        echo "KSH 확장 글로빙 감지 -> 상단에 shopt -s extglob 추가 필요"
    elif [[ "$err_msg" == *"unexpected token \`|&'"* ]]; then
        echo "KSH Co-process(|&) 감지 -> coproc 또는 Here-Doc 구조로 재작성 필요"
    elif [[ "$src_txt" == *"set -A"* ]]; then
        echo "미변환 KSH 배열(set -A) 감지 -> 99_site_custom.rules 룰 추가 필요"
    elif [[ "$src_txt" == *"typeset"* ]]; then
        echo "특수 typeset 옵션 감지 -> declare 또는 printf 포맷팅 룰 추가 필요"
    else
        echo "원문 구문 확인 후 99_site_custom.rules 패턴 추가 또는 수동 교정"
    fi
}

TOTAL_FILES=$(find "$ABS_TMP" -type f ! -name "_compiled_rules.sed" ! -name "*.tmp" | wc -l | tr -d ' ')
CURRENT_CNT=0

while IFS= read -r -d '' target_file; do
    CURRENT_CNT=$((CURRENT_CNT + 1))
    mime_type=$(file --mime-type -b "$target_file" 2>/dev/null || echo "text/plain")
    if [[ "$mime_type" == *"octet-stream"* ]] || [[ "$mime_type" == *"application/x-executable"* ]]; then
        if [ "$DEBUG_MODE" -eq 1 ]; then
            echo "  [SKIP ][03] $target_file (REASON: BINARY_FILE)"
        fi
        continue
    fi

    rel_path="${target_file#$ABS_TMP/}"
    fname="${rel_path##*/}"

    log_progress "03" "[$CURRENT_CNT/$TOTAL_FILES] 문법 검증 중: $fname"

    syntax_err=$(bash -n "$target_file" 2>&1 | tr -d '\0' || true)

    if [ -n "$syntax_err" ]; then
        handle_exception ERR_SYN_0301 "$fname" "" || true
        while IFS= read -r line; do
            [ -z "$line" ] && continue

            # bash -n이 2번째 줄에 부수적으로 출력하는 단순 코드 에코 라인(line N: `...')은 중복 행 방지를 위해 스킵
            if echo "$line" | grep -q 'line [0-9][0-9]*: `'; then
                continue
            fi

            line_num=$(echo "$line" | sed -n 's/.*line \([0-9][0-9]*\).*/\1/p' | head -n 1)
            [ -z "$line_num" ] && line_num="1"

            if [[ "$line" == *"unexpected end of file"* ]]; then
                eof_info=$(diagnose_eof_cause "$target_file")
                raw_code="${eof_info%%$'\t'*}"
                fix_guide="${eof_info#*$'\t'}"
            else
                raw_code=$(get_source_context "$target_file" "$line_num")
                [ -z "$raw_code" ] && raw_code="[빈 라인]"
                fix_guide=$(get_fix_guide "$line" "$raw_code")
            fi

            # 에러 메시지 앞의 불필요한 임시 디렉터리 절대경로 제거 (가독성 향상)
            short_err="${line#$ABS_TMP/}"

            clean_code=$(echo "$raw_code" | tr -d '\r' | sed 's/"/""/g')
            clean_err=$(echo "$short_err" | tr -d '\r' | sed 's/"/""/g')
            clean_guide=$(echo "$fix_guide" | tr -d '\r' | sed 's/"/""/g')

            echo "\"$rel_path\",$line_num,\"$fname\",\"Bash 문법 오류\",\"$clean_code\",\"$clean_err\",\"$clean_guide\"" >> "$REPORT_CSV"
        done <<< "$syntax_err"
    fi
done < <(find "$ABS_TMP" -type f ! -name "_compiled_rules.sed" ! -name "*.tmp" -print0)
log_progress_end

log_info "Bash 문법 검증 프로세스 완료 (2번 장표 추출 완료)"
