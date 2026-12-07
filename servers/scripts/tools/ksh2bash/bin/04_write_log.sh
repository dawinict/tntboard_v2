#!/bin/bash
# ==============================================================================
# Script Name : 04_write_log.sh
# Description : Queue 기반 정밀 대조 및 룰셋-주석 자동 매핑(Reverse-Lookup) 적용
# ==============================================================================
set -eo pipefail
SCRIPT_TAG="04"

source "$(dirname "$0")/common_logger.sh"
set_uncaught_exception_handler

SRC_DIR="$1"
DST_DIR="$2"
REPORT_FILE="$3"

if [ -z "$SRC_DIR" ] || [ -z "$DST_DIR" ] || [ -z "$REPORT_FILE" ]; then
    throw_exception ERR_SYS_0102 "04_write_log.sh 인자 부족"
fi

echo "▶ [PHASE 4] 마이그레이션 변경 이력 장표(Diff Report) 작성 중..."

get_utf8_content() {
    local file="$1"
    if iconv -f UTF-8 -t UTF-8 "$file" >/dev/null 2>&1; then
        cat "$file"
    else
        iconv -f CP949 -t UTF-8 "$file" 2>/dev/null || cat "$file"
    fi
}

# ==============================================================================
# 룰셋 파일 파싱: '패턴 -> 주석(카테고리)' 딕셔너리 생성
# ==============================================================================
RULE_MAP_FILE="$(mktemp)"
shopt -s nullglob
for r_file in "$BASE_DIR/rules/"*.rules; do
    awk '
    # [수정] 맨 앞이 #이더라도 #! (Shebang 룰)이면 주석 처리하지 않고 패스
    /^[[:space:]]*#/ && !/^[[:space:]]*#!/ { 
        cmt = $0
        sub(/^[[:space:]]*#[[:space:]]*([0-9]+\.[[:space:]]*)?/, "", cmt)
        # === 같은 장식용 주석은 무시
        if (cmt !~ /^[=-]+$/ && cmt != "") {
            last_comment = cmt
        }
        next
    }
    /^[[:space:]]*$/ { next }
    {
        if (match($0, /[[:space:]]*->[[:space:]]*/) || match($0, /[[:space:]]*~>[[:space:]]*/)) {
            src = substr($0, 1, RSTART - 1)
            sub(/^[[:space:]]+/, "", src); sub(/[[:space:]]+$/, "", src)
            if (src != "" && last_comment != "") {
                print src "\t" last_comment
            }
        }
    }
    ' "$r_file" >> "$RULE_MAP_FILE"
done
shopt -u nullglob
# ==============================================================================

RAW_REPORT="${REPORT_FILE}.raw"
echo '파일 경로,라인 번호,파일명,오류 내용,해당 쉘 구문,수정 가이드' > "$RAW_REPORT"

find "$DST_DIR" -type f ! -name "_compiled_rules.sed" -print0 | while IFS= read -r -d '' dst_file; do
    rel_path="${dst_file#$DST_DIR/}"
    src_file="$SRC_DIR/$rel_path"

    if [ ! -f "$src_file" ]; then
        continue
    fi

    if diff -q --strip-trailing-cr "$src_file" "$dst_file" >/dev/null 2>&1; then
        continue
    fi

    log_progress "04" "Diff 리포트 추출 중: $rel_path"

    diff -u --strip-trailing-cr <(get_utf8_content "$src_file") <(get_utf8_content "$dst_file") | awk -v rel_path="$rel_path" -v filename="$(basename "$rel_path")" -v rule_map_file="$RULE_MAP_FILE" '
    BEGIN {
        curr_old_line = 0
        del_cnt = 0
        add_cnt = 0
        rule_cnt = 0
        
        while ((getline line < rule_map_file) > 0) {
            split(line, arr, "\t")
            if (arr[1] != "") {
                rule_cnt++
                rule_patterns[rule_cnt] = arr[1]
                rule_comments[rule_cnt] = arr[2]
            }
        }
        close(rule_map_file)
    }

    # [매핑 함수] 삭제된 코드(del_text) 및 추가된 코드(add_text) 기반 사유 추출
    function get_reason(d_text, a_text, default_reason) {
        # [특별 예외] Here-Doc 교정 건 하드코딩
        if (index(d_text, "EOF") > 0 || index(d_text, "EOJ") > 0 || index(a_text, "EOF") > 0 || index(a_text, "EOJ") > 0) {
            return "다중 라인(Here-Doc) 구조 교정"
        }
        
        for (r = 1; r <= rule_cnt; r++) {
            pat = rule_patterns[r]
            
            if (index(d_text, pat) > 0) return rule_comments[r]
            if (match(pat, /[a-zA-Z_]{3,}/)) {
                kw = substr(pat, RSTART, RLENGTH)
                if (index(d_text, kw) > 0) return rule_comments[r]
            }
            if (index(pat, "==") > 0 && index(d_text, "==") > 0) return rule_comments[r]
            if (index(pat, "${") > 0 && index(d_text, "${") > 0) return rule_comments[r]
        }
        return default_reason
    }

    function flush_block() {
        if (del_cnt == 0 && add_cnt == 0) return

        min_cnt = (del_cnt < add_cnt) ? del_cnt : add_cnt
        for (i = 1; i <= min_cnt; i++) {
            d_text = del_text[i]
            a_text = add_text[i]
            l_num  = del_line[i]
            
            sub(/\r$/, "", d_text)
            sub(/\r$/, "", a_text)
            if (d_text == a_text) continue

            reason = get_reason(d_text, a_text, "KSH 구문 치환")
            
            gsub(/"/, "\"\"", d_text)
            gsub(/"/, "\"\"", a_text)
            print "\"" rel_path "\"," l_num ",\"" filename "\",\"" reason "\",\" " d_text "\",\" " a_text "\""
        }

        if (del_cnt > min_cnt) {
            for (i = min_cnt + 1; i <= del_cnt; i++) {
                d_text = del_text[i]
                l_num  = del_line[i]
                sub(/\r$/, "", d_text)
                
                reason = get_reason(d_text, "", "KSH 구문 삭제")
                
                gsub(/"/, "\"\"", d_text)
                print "\"" rel_path "\"," l_num ",\"" filename "\",\"" reason "\",\" " d_text "\",\"[삭제됨]\""
            }
        }

        if (add_cnt > min_cnt) {
            last_l_num = (del_cnt > 0) ? del_line[del_cnt] : curr_old_line
            for (i = min_cnt + 1; i <= add_cnt; i++) {
                a_text = add_text[i]
                sub(/\r$/, "", a_text)
                
                reason = get_reason("", a_text, "Bash 구문 추가")
                
                gsub(/"/, "\"\"", a_text)
                print "\"" rel_path "\"," last_l_num ",\"" filename "\",\"" reason "\",\" [없음] \",\" " a_text "\""
            }
        }

        del_cnt = 0
        add_cnt = 0
        delete del_text
        delete del_line
        delete add_text
    }

    BEGIN {
        curr_old_line = 0
        del_cnt = 0
        add_cnt = 0
    }
    /^@@/ {
        flush_block()
        if (match($0, /@@ -[0-9]+(,[0-9]+)? \+[0-9]+(,[0-9]+)? @@/)) {
            hunk = substr($0, RSTART, RLENGTH)
            split(hunk, parts, " ")
            old_part = parts[2]
            sub(/^-/, "", old_part)
            split(old_part, subparts, ",")
            curr_old_line = subparts[1] - 1
        }
        next
    }
    /^ / {
        flush_block()
        curr_old_line++
        next
    }
    /^-/ {
        if (/^---/) next
        curr_old_line++
        del_cnt++
        del_text[del_cnt] = substr($0, 2)
        del_line[del_cnt] = curr_old_line
        next
    }
    /^\+/ {
        if (/^\+\+\+/) next
        add_cnt++
        add_text[add_cnt] = substr($0, 2)
        next
    }
    END {
        flush_block()
    }
    ' >> "$RAW_REPORT" || true
done
log_progress_end

rm -f "$RULE_MAP_FILE"
sed -i 's/\r$//' "$RAW_REPORT"
printf '\xEF\xBB\xBF' > "$REPORT_FILE"
cat "$RAW_REPORT" >> "$REPORT_FILE"
rm -f "$RAW_REPORT"

log_info "Diff 장표 작성 완료 (UTF-8 BOM 완벽 적용): $REPORT_FILE"
