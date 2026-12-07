#!/bin/bash
# ==============================================================================
# Script Name : 02_convert_file.sh
# Description : Here-Doc 정밀 보호(Auto-Healer) + SED 규칙 기반 KSH->Bash 변환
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

# 마커가 붙은 Here-Doc 내부 라인과 순수 주석 라인(Shebang 제외)은 치환에서 완벽 보호
cat << 'SEDRULE' > "$COMPILED_RULE"
/^__KSH2BASH_HDOC__/ b
/^[[:space:]]*#[^!]/ b
/^[[:space:]]*#$/ b

SEDRULE

for rule_file in "${rule_files[@]}"; do
    [ -f "$rule_file" ] || continue
    awk '
        { sub(/\r$/, "", $0) }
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

while IFS= read -r -d '' target_file; do
    CURRENT_CNT=$((CURRENT_CNT + 1))
    mime_type=$(file --mime-type -b "$target_file" 2>/dev/null || echo "text/plain")
    if [[ "$mime_type" == *"octet-stream"* ]] || [[ "$mime_type" == *"application/x-executable"* ]] || [[ "$mime_type" == *"application/x-sharedlib"* ]]; then
        if [ "$DEBUG_MODE" -eq 1 ]; then echo "  [SKIP ][02] $target_file (REASON: BINARY_FILE)"; fi
        continue
    fi

    log_progress "02" "[$CURRENT_CNT/$TOTAL_FILES] 룰 적용 중: $(basename "$target_file")"

    # 1단계: CRLF 정제 + Here-Doc 자동 교정 및 본문 보호 마커(__KSH2BASH_HDOC__) 부착
    awk '
    BEGIN { expected_tag = ""; inside = 0 }
    {
        sub(/\r$/, "", $0)
        line = $0

        if (inside == 1) {
            clean_line = line
            sub(/^[ \t]+/, "", clean_line)
            sub(/[ \t]+$/, "", clean_line)

            if (clean_line == expected_tag) {
                print "__KSH2BASH_HDOC__" expected_tag
                inside = 0
            } else if ((expected_tag == "EOJ" && clean_line == "EOF") || (expected_tag == "EOF" && clean_line == "EOJ")) {
                print "__KSH2BASH_HDOC__" expected_tag
                inside = 0
            } else {
                print "__KSH2BASH_HDOC__" line
            }
        } else {
            print line
            if (line !~ /^[ \t]*#/ && line !~ /<<</ && match(line, /<<[ \t]*-?[ \t]*\\?["\047]?[A-Za-z0-9_]+["\047]?/)) {
                raw_tag = substr(line, RSTART, RLENGTH)
                sub(/^<<[ \t]*-?[ \t]*\\?/, "", raw_tag)
                gsub(/["\047]/, "", raw_tag)
                expected_tag = raw_tag
                inside = 1
            }
        }
    }
    ' "$target_file" > "${target_file}.healed" 2>/dev/null || true

    if [ -s "${target_file}.healed" ]; then
        cat "${target_file}.healed" > "$target_file"
        rm -f "${target_file}.healed"
    else
        rm -f "${target_file}.healed"
    fi

    # 2단계: 컴파일된 SED 규칙 일괄 적용
    try_with_code ERR_SED_0203 "SED 치환 적용 ($target_file)" sed -i -f "$COMPILED_RULE" "$target_file" || true

    # 3단계: Here-Doc 보호 마커 제거 및 잔여 CR(\r) 최종 정제
    sed -i -e 's/^__KSH2BASH_HDOC__//' -e 's/\r$//' "$target_file" 2>/dev/null || true

done < <(find "$TARGET_DIR" -type f ! -name "_compiled_rules.sed" -print0)
log_progress_end

if [ "$DEBUG_MODE" -eq 1 ]; then
    log_info "DEBUG MODE: SED 규칙 파일 보존 ($COMPILED_RULE)"
else
    rm -f "$COMPILED_RULE"
fi

log_info "SED 규칙 변환 및 개행문자(LF) 정제 완료"
