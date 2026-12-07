#!/bin/bash
# ==============================================================================
# Script Name : check_rules.sh
# Description : 룰셋(*.rules) 정적 검증 도구 (xargs 제거 및 sed 내장 이스케이프 적용)
# ==============================================================================
set -eo pipefail

BASE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RULE_DIR="${BASE_DIR}/rules"

# [1] 검사 대상 룰 파일 수집 (인자 지정 시 단일 파일, 미지정 시 rules/*.rules 전체)
TARGET_FILES=()
if [ -n "$1" ]; then
    if [ ! -f "$1" ]; then
        echo "  🚨 [ERROR] 지정한 룰 파일을 찾을 수 없습니다: $1" >&2
        exit 1
    fi
    TARGET_FILES+=("$1")
else
    shopt -s nullglob
    TARGET_FILES=("$RULE_DIR"/*.rules)
    shopt -u nullglob
    if [ ${#TARGET_FILES[@]} -eq 0 ]; then
        echo "  🚨 [ERROR] 검사할 룰 파일(*.rules)이 $RULE_DIR 디렉터리에 존재하지 않습니다." >&2
        exit 1
    fi
fi

echo "==================================================="
echo "  [Rule Checker] 마이그레이션 룰셋 검증 프로세스"
if [ -n "$1" ]; then
    echo "  - 검사 모드: 단일 파일 정밀 검증 ($1)"
else
    echo "  - 검사 모드: 전체 룰셋 일괄 스캔 (${#TARGET_FILES[@]}개 파일)"
fi
echo "==================================================="

TOTAL_ERR_CNT=0

# [2] 파일별 검증 루프
for RULE_FILE in "${TARGET_FILES[@]}"; do
    echo "▶ 대상 파일 검증 중: $(basename "$RULE_FILE")"
    FILE_ERR_CNT=0
    LINE_NUM=0

    while IFS= read -r line || [ -n "$line" ]; do
        LINE_NUM=$((LINE_NUM + 1))
        line=$(echo "$line" | tr -d '\r')

        # 주석 및 공백 라인 스킵
        if [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]]; then
            continue
        fi

        # 1. 구분자( -> 또는 ~> ) 유무 및 추출 검사
        local_sep=""
        if [[ "$line" == *"->"* ]]; then
            local_sep="->"
        elif [[ "$line" == *"~>"* ]]; then
            local_sep="~>"
        else
            echo "  ❌ [Line $LINE_NUM] 포맷 오류: 구분자('->' 또는 '~>')가 없습니다."
            echo "     => 구문: $line"
            FILE_ERR_CNT=$((FILE_ERR_CNT + 1))
            continue
        fi

        # [수정포인트] xargs 파싱 에러(unmatched quote) 방지를 위해 sed 기반 트림 적용
        src_raw="${line%%${local_sep}*}"
        dst_raw="${line#*${local_sep}}"
        src_pattern=$(echo "$src_raw" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
        dst_pattern=$(echo "$dst_raw" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')

        # 2. 좌변(src) 빈값 검사
        if [ -z "$src_pattern" ]; then
            echo "  ❌ [Line $LINE_NUM] 구문 오류: 치환 대상(좌변)이 비어있습니다."
            FILE_ERR_CNT=$((FILE_ERR_CNT + 1))
        fi

        # 3. 따옴표 및 역백틱 짝맞춤 검사 (치환 후 소스 파손 위험 포착)
        q1=$(echo "$dst_pattern" | grep -o "'" | wc -l || true)
        q2=$(echo "$dst_pattern" | grep -o '"' | wc -l || true)
        q3=$(echo "$dst_pattern" | grep -o '`' | wc -l || true)

        if [ $((q1 % 2)) -ne 0 ]; then
            echo "  ⚠️ [Line $LINE_NUM] 파손 위험: 우변(치환문)에 홑따옴표(') 짝이 맞지 않습니다."
            echo "     => $line"
            FILE_ERR_CNT=$((FILE_ERR_CNT + 1))
        fi
        if [ $((q2 % 2)) -ne 0 ]; then
            echo "  ⚠️ [Line $LINE_NUM] 파손 위험: 우변(치환문)에 쌍따옴표(\") 짝이 맞지 않습니다."
            echo "     => $line"
            FILE_ERR_CNT=$((FILE_ERR_CNT + 1))
        fi
        if [ $((q3 % 2)) -ne 0 ]; then
            echo "  ⚠️ [Line $LINE_NUM] 파손 위험: 우변(치환문)에 역백틱(\`) 짝이 맞지 않습니다!"
            echo "     => $line"
            FILE_ERR_CNT=$((FILE_ERR_CNT + 1))
        fi

        # 4. sed 치환자 구문 내 이스케이프 미비 검사 (& 기호 방어)
        if echo "$dst_pattern" | grep -qE '([^\\]|^)&' ; then
            echo "  ⚠️ [Line $LINE_NUM] 치환 오류 위험: 이스케이프 되지 않은 특수기호(&) 존재"
            echo "     => $line"
            FILE_ERR_CNT=$((FILE_ERR_CNT + 1))
        fi

    done < "$RULE_FILE"

    if [ $FILE_ERR_CNT -eq 0 ]; then
        echo "  └─ ✅ 이상 없음"
    else
        echo "  └─ ⚠️ $FILE_ERR_CNT 건의 결함 포착"
    fi
    echo ""
    TOTAL_ERR_CNT=$((TOTAL_ERR_CNT + FILE_ERR_CNT))
done

# [3] 통합 요약 리포트 및 Exit Code 반환
echo "==================================================="
echo " 📊 [RULE CHECKER SUMMARY REPORT]"
echo "==================================================="
echo "  • 스캔한 룰 파일 수 : ${#TARGET_FILES[@]} 개"
echo "  • 총 포획된 위험 건수 : ${TOTAL_ERR_CNT} 건"
echo "==================================================="

if [ $TOTAL_ERR_CNT -eq 0 ]; then
    echo "  ✅ [SUCCESS] 전체 룰셋 검증 완료: 파손 위험 요소가 없습니다."
    echo "==================================================="
    exit 0
else
    echo "  🚨 [FAIL] 룰셋 내 결함이 존재합니다. 위 라인을 수정한 후 재시도하세요."
    echo "==================================================="
    exit 1
fi
