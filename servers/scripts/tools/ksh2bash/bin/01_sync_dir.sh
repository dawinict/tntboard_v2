#!/bin/bash
# ==============================================================================
# Script Name : 01_sync_dir.sh
# Description : 화이트리스트 확장자 및 블랙리스트 키워드 기반 안전 동기화
# ==============================================================================
set -eo pipefail
SCRIPT_TAG="01"

source "$(dirname "$0")/common_logger.sh"
set_uncaught_exception_handler

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PRJ_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONF_FILE="$PRJ_ROOT/config/migration.conf"

if [ -f "$CONF_FILE" ]; then
    # shellcheck disable=SC1090
    source "$CONF_FILE"
fi

# 화이트리스트 확장자 (공백 또는 쉼표 구분 다중 지정 지원: 예 "sh ksh")
TARGET_EXTS="${FILE_EXT:-sh}"
TARGET_EXTS="${TARGET_EXTS//,/ }"

SRC_DIR="$1"
TMP_DIR="$2"

if [ -z "$SRC_DIR" ] || [ ! -d "$SRC_DIR" ]; then
    throw_exception ERR_SYS_0102 "$SRC_DIR"
fi

mkdir -p "$TMP_DIR"
ABS_TMP_DIR="$(cd "$TMP_DIR" && pwd)"

log_info "동기화 대상 화이트리스트 확장자: [$TARGET_EXTS]"

# 1. 확장자 화이트리스트 조건 구성
EXT_ARGS=()
for ext in $TARGET_EXTS; do
    ext="${ext#.}"
    [ -z "$ext" ] && continue
    if [ ${#EXT_ARGS[@]} -gt 0 ]; then
        EXT_ARGS+=("-o")
    fi
    EXT_ARGS+=("-name" "*.$ext")
done

if [ ${#EXT_ARGS[@]} -eq 0 ]; then
    EXT_ARGS=("-name" "*.sh")
fi

# 2. 블랙리스트 디렉터리 키워드 조건 구성 (예: old -> */*old*/* 모두 차단)
EXCLUDE_ARGS=()
if [ ${#EXCLUDE_KEYWORDS[@]} -gt 0 ]; then
    for kw in "${EXCLUDE_KEYWORDS[@]}"; do
        [ -z "$kw" ] && continue
        if [ "$kw" = ".git" ]; then
            EXCLUDE_ARGS+=("-not" "-path" "*/.git/*")
        else
            EXCLUDE_ARGS+=("-not" "-path" "*/*${kw}*/*")
        fi
    done
    log_info "블랙리스트 경로 키워드 제외 적용: (${EXCLUDE_KEYWORDS[*]})"
fi

cd "$SRC_DIR" || throw_exception ERR_SYS_0102 "cd $SRC_DIR Failed"

try_with_code ERR_SYS_0101 "01_sync_dir" \
    find . -type f "${EXCLUDE_ARGS[@]}" \( "${EXT_ARGS[@]}" \) -exec cp --parents -p {} "$ABS_TMP_DIR" \;

SYNC_CNT=$(find "$ABS_TMP_DIR" -type f | wc -l | tr -d ' ')
log_info "파일 탐색 및 동기화 완료 (총 ${SYNC_CNT}개 파일 복사됨)"
