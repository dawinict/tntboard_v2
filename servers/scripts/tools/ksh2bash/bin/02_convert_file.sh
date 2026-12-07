#!/bin/bash
# ==============================================================================
# Script Name : 02_convert_file.sh
# Description : SED 규칙 기반 KSH->Bash 구문 변환 및 Here-Doc 자동 복구(Auto-Healer)
# ==============================================================================
set -eo pipefail
SCRIPT_TAG="02"

source "$(dirname "$0")/common_logger.sh"
set_uncaught_exception_handler

TARGET_DIR="$1"
RULE_DIR="$BASE_DIR/rules"
COMPILED_RULE="$TARGET_DIR/_compiled_rules.sed"

if [ -z "$TARGET_DIR" ] || [ ! -d "$TARGET_DIR" ]; then
    throw_exception ERR_SYS_0102 "$TARGET_DIR"
fi

shopt -s nullglob
rule_files=("$RULE_DIR"/*.rules)
shopt -u nullglob

if [ ${#rule_files[@]} -eq 0 ]; then
    throw_exception ERR_RULE_0201 "$RULE_DIR"
fi

echo "▶ [PHASE 2] SED 규칙 변환 적용..."

cat << 'SEDRULE' > "$COMPILED_RULE"
/<<[[:space:]]*-*[[:space:]]*['"]\{0,1\}[A-Za-z0-9_]\{1,\}['"]\{0,1\}/,/^[[:space:]]*['"]\{0,1\}[A-Za-z0-9_]\{1,\}['"]\{0,1\}[[:space:]]*$/ b

SEDRULE

for rule_file in "${rule_files[@]}"; do
    [ -f "$rule_file" ] || continue
    awk '
        /^[[:space:]]*#![^[:space:]]+/ {
            line = $0
            if (match(line, /[[:space:]]*->[[:space:]]*/)) {
                src = substr(line, 1, RSTART - 1)
                dst = substr(line, RSTART + RLENGTH)
                sub(/^[[:space:]]+/, "", src); sub(/[[:space:]]+$/, "", src)
                sub(/^[[:space:]]+/, "", dst); sub(/[[:space:]]+$/, "", dst)
                if (src != "") {
                    gsub(/\\/, "\\\\", src); gsub(/\./, "\\.", src); gsub(/\*/, "\\*", src)
                    gsub(/\[/, "\\[", src); gsub(/\]/, "\\]", src); gsub(/\$/, "\\$", src); gsub(/\^/, "\\^", src)
                    gsub(/@/, "\\@", src);  gsub(/\\/, "\\\\", dst); gsub(/@/, "\\@", dst);  gsub(/&/, "\\&", dst)
                    print "s@" src "@" dst "@g"
                }
                next
            }
        }
        /^[[:space:]]*#/ { print $0; next }
        /^[[:space:]]*$/ { next }
        {
            line = $0
            if (match(line, /[[:space:]]*->[[:space:]]*/)) {
                src = substr(line, 1, RSTART - 1)
                dst = substr(line, RSTART + RLENGTH)
                sub(/^[[:space:]]+/, "", src); sub(/[[:space:]]+$/, "", src)
                sub(/^[[:space:]]+/, "", dst); sub(/[[:space:]]+$/, "", dst)
                if (src != "") {
                    gsub(/\\/, "\\\\", src); gsub(/\./, "\\.", src); gsub(/\*/, "\\*", src)
                    gsub(/\[/, "\\[", src); gsub(/\]/, "\\]", src); gsub(/\$/, "\\$", src); gsub(/\^/, "\\^", src)
                    gsub(/@/, "\\@", src);  gsub(/\\/, "\\\\", dst); gsub(/@/, "\\@", dst);  gsub(/&/, "\\&", dst)
                    print "s@" src "@" dst "@g"
                }
            } else if (match(line, /[[:space:]]*~>[[:space:]]*/)) {
                src = substr(line, 1, RSTART - 1)
                dst = substr(line, RSTART + RLENGTH)
                sub(/^[[:space:]]+/, "", src); sub(/[[:space:]]+$/, "", src)
                sub(/^[[:space:]]+/, "", dst); sub(/[[:space:]]+$/, "", dst)
                if (src != "") {
                    gsub(/@/, "\\@", src); gsub(/@/, "\\@", dst)
                    print "s@" src "@" dst "@g"
                }
            } else if (line ~ /^[[:space:]]*s[@\/|#]/) {
                print line
            }
        }
    ' "$rule_file" >> "$COMPILED_RULE"
    echo "" >> "$COMPILED_RULE"
done

sed -n -f "$COMPILED_RULE" /dev/null 2>/dev/null || throw_exception ERR_SED_0202 "$COMPILED_RULE"

TOTAL_FILES=$(find "$TARGET_DIR" -type f ! -name "_compiled_rules.sed" | wc -l | tr -d ' ')
CURRENT_CNT=0

find "$TARGET_DIR" -type f ! -name "_compiled_rules.sed" -print0 | while IFS= read -r -d '' target_file; do
    CURRENT_CNT=$((CURRENT_CNT + 1))
    mime_type=$(file --mime-type -b "$target_file" 2>/dev/null || echo "text/plain")
    if [[ "$mime_type" == *"octet-stream"* ]] || [[ "$mime_type" == *"executable"* ]]; then
        if [ "$DEBUG_MODE" -eq 1 ]; then echo "  [SKIP ][02] $target_file (REASON: BINARY_FILE)"; fi
        continue
    fi

    log_progress "02" "[$CURRENT_CNT/$TOTAL_FILES] 룰 적용 중: $(basename "$target_file")"

    awk '
    BEGIN { expected_tag = ""; inside = 0 }
    {
        line = $0
        
        if (inside == 1) {
            clean_line = line
            sub(/^[ \t]+/, "", clean_line)
            sub(/[ \t\r]+$/, "", clean_line)

            if (clean_line == expected_tag) {
                line = expected_tag
                inside = 0
            }
            else if ((expected_tag == "EOJ" && clean_line == "EOF") || (expected_tag == "EOF" && clean_line == "EOJ")) {
                line = expected_tag
                inside = 0
            }
            
            print line
        } else {
            print line
            if (match(line, /<<[ \t]*-?[ \t]*["\047]?[A-Za-z0-9_]+["\047]?/)) {
                raw_tag = substr(line, RSTART, RLENGTH)
                sub(/<<[ \t]*-?[ \t]*/, "", raw_tag)
                gsub(/["\047]/, "", raw_tag)
                expected_tag = raw_tag
                inside = 1
            }
        }
    }
    ' "$target_file" > "${target_file}.healed" 2>/dev/null || true
    
    if [ -s "${target_file}.healed" ]; then
        mv "${target_file}.healed" "$target_file"
    else
        rm -f "${target_file}.healed"
    fi

    try_with_code ERR_SED_0203 "SED 치환 적용 ($target_file)" sed -i -f "$COMPILED_RULE" "$target_file" || true
done
log_progress_end

# ==============================================================================
# [추가] 작업 디렉터리(tmp_) 내 변환 대상 파일의 윈도우 개행문자(^M / CR) 일괄 제거
# ==============================================================================
log_info "작업 디렉터리 개행문자(CRLF -> LF) 일괄 정제 중..."
find "$TARGET_DIR" -type f ! -name "_compiled_rules.sed" -print0 | while IFS= read -r -d '' clean_file; do
    mime_type=$(file --mime-type -b "$clean_file" 2>/dev/null || echo "text/plain")
    if [[ "$mime_type" != *"octet-stream"* ]] && [[ "$mime_type" != *"executable"* ]]; then
        sed -i 's/\r$//' "$clean_file" 2>/dev/null || true
    fi
done

if [ "$DEBUG_MODE" -eq 1 ]; then
    log_info "DEBUG MODE: SED 규칙 파일 보존 ($COMPILED_RULE)"
else
    rm -f "$COMPILED_RULE"
fi

log_info "SED 규칙 변환 처리 완료"
