#!/bin/bash
# ==============================================================================
# Script Name : 03_check_syntax.sh
# Description : 변환된 Bash 스크립트 문법 검사 (bash -n) 및 2번 장표(원문 구문 포함) 추출
# ==============================================================================
set -eo pipefail
SCRIPT_TAG="03"

source "$(dirname "$0")/common_logger.sh"
set_uncaught_exception_handler

SRC_DIR="$1"
TMP_DIR="$2"
REPORT_CSV="${3:-$BASE_DIR/logs/syntax_error_report_$(date +%Y%m%d_%H%M%S).csv}"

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

# 파일 내 특정 라인의 원문을 UTF-8로 안전하게 추출하는 헬퍼 함수
get_source_line() {
    local file="$1"
    local target_ln="$2"
    {
        if iconv -f UTF-8 -t UTF-8 "$file" >/dev/null 2>&1; then
            cat "$file"
        else
            iconv -f CP949 -t UTF-8 "$file" 2>/dev/null || cat "$file"
        fi
    } | awk -v ln="$target_ln" 'NR == ln { gsub(/\r$/, "", $0); print $0; exit }'
}

TOTAL_FILES=$(find "$ABS_TMP" -type f ! -name "_compiled_rules.sed" ! -name "*.tmp" | wc -l | tr -d ' ')
CURRENT_CNT=0

find "$ABS_TMP" -type f ! -name "_compiled_rules.sed" ! -name "*.tmp" -print0 | while IFS= read -r -d '' target_file; do
    CURRENT_CNT=$((CURRENT_CNT + 1))
    mime_type=$(file --mime-type -b "$target_file" 2>/dev/null || echo "text/plain")
    if [[ "$mime_type" == *"octet-stream"* ]] || [[ "$mime_type" == *"executable"* ]]; then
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
            
            # 첫 번째 라인 번호만 1개 추출
            line_num=$(echo "$line" | grep -oP 'line \K[0-9]+' | head -n 1 || echo "1")
            
            # 해당 라인의 실제 소스 코드 원문 추출 및 CSV 이스케이프
            raw_code=$(get_source_line "$target_file" "$line_num")
            clean_code=$(echo "$raw_code" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/"/""/g')
            [ -z "$clean_code" ] && clean_code="[EOF 또는 빈 라인]"
            
            # 에러 메시지 정제 및 CSV 이스케이프
            clean_err=$(echo "$line" | tr -d '\r' | sed 's/"/""/g')
            
            echo "\"$rel_path\",$line_num,\"$fname\",\"Bash 문법 오류\",\"$clean_code\",\"$clean_err\",\"문법 검증 및 수정 필요\"" >> "$REPORT_CSV"
        done <<< "$syntax_err"
    fi
done
log_progress_end

log_info "Bash 문법 검증 프로세스 완료 (2번 장표 추출 완료)"
