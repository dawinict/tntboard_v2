#!/bin/bash
# ==============================================================================
# Script Name : gen_rule.sh (Rule Wizard - Offline Ver.)
# Description : 사용자의 직관적인 입력을 받아 BRE 정규식 룰(~>)로 자동 변환
# ==============================================================================

echo "================================================"
echo " 🧙‍♂️ KSH -> Bash 정규식 룰 생성 마법사 (Offline Ver.)"
echo "================================================"
echo "💡 가이드: 원문에서 매번 바뀌는 [변수]나 [데이터] 자리에 V1, V2, V3 를 적어주세요."
echo "   (팁: V1은 '변수명(영문/숫자/_)'으로, V2/V3는 '모든 문자(데이터)'로 인식합니다)"
echo "------------------------------------------------"

read -p "1. KSH 원본 패턴을 입력하세요 : " src_input
read -p "2. Bash 타겟 패턴을 입력하세요 : " tgt_input

if [[ -z "$src_input" || -z "$tgt_input" ]]; then
    echo "입력값이 부족하여 취소합니다."
    exit 1
fi

# [1] 원본 패턴 이스케이프 처리 (정규식 특수문자 무효화)
safe_src="${src_input//\\/\\\\}"
safe_src="${safe_src//./\\.}"
safe_src="${safe_src//\*/\\*}"
safe_src="${safe_src//^/\\^}"
safe_src="${safe_src//$/\\$}"
safe_src="${safe_src//\[/\\[}"
safe_src="${safe_src//\]/\\]}"

# [2] V1, V2, V3 를 정규식 캡처 그룹으로 변환
# V1: 일반적인 변수명 매칭용 (공백 불가)
safe_src="${safe_src//V1/\\([A-Za-z0-9_]*\\)}"
# V2, V3: 일반적인 데이터/문자열 매칭용 (공백 포함 모두 허용)
safe_src="${safe_src//V2/\\(.*\\)}"
safe_src="${safe_src//V3/\\(.*\\)}"

# 괄호 앞뒤 공백에 대한 유연성 추가 (선택 사항)
safe_src="${safe_src// (/ *\( }"
safe_src="${safe_src// )/ *\) }"

# [3] 타겟 패턴을 백레퍼런스(\1, \2)로 변환
safe_tgt="${tgt_input}"
safe_tgt="${safe_tgt//V1/\\1}"
safe_tgt="${safe_tgt//V2/\\2}"
safe_tgt="${safe_tgt//V3/\\3}"

echo ""
echo "================================================"
echo "✨ [생성 완료] 룰 복사 준비 완료!"
echo "👇 아래 룰을 00_core_syntax.rules 또는 99_site_custom.rules 에 복사하세요."
echo "================================================"
echo "${safe_src} ~> ${safe_tgt}"
echo "================================================"
