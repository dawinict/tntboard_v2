#!/bin/bash
# ==============================================================================
# Script Name : 01_sync_dir.sh
# Description : 원본 디렉터리에서 특정 확장자 파일만 임시 작업 공간으로 안전 동기화
# ==============================================================================
set -eo pipefail
SCRIPT_TAG="01"

source "$(dirname "$0")/common_logger.sh"
set_uncaught_exception_handler

# Config 로드 및 확장자 세팅
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PRJ_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONF_FILE="$PRJ_ROOT/config/migration.conf"

if [ -f "$CONF_FILE" ]; then
    source "$CONF_FILE"
fi

# config에 FILE_EXT가 비어있을 경우를 대비한 기본값(sh) 세팅
TARGET_EXT="${FILE_EXT:-sh}"

SRC_DIR="$1"
TMP_DIR="$2"

if [ -z "$SRC_DIR" ] || [ ! -d "$SRC_DIR" ]; then
    throw_exception ERR_SYS_0102 "$SRC_DIR"
fi

# TMP_DIR을 절대 경로로 변환 (아래에서 cd로 경로를 이동해도 위치를 잃지 않도록 함)
mkdir -p "$TMP_DIR"
ABS_TMP_DIR="$(cd "$TMP_DIR" && pwd)"

log_info "동기화 대상 확장자: .$TARGET_EXT"

# SRC_DIR로 진입하여 find로 확장자 필터링 후 디렉터리 트리 유지(cp --parents) 복사
cd "$SRC_DIR" || throw_exception ERR_SYS_0102 "cd $SRC_DIR Failed"

try_with_code ERR_SYS_0101 "01_sync_dir" find . -type f -name "*.$TARGET_EXT" -exec cp --parents {} "$ABS_TMP_DIR" \;

log_info "파일 탐색 및 동기화 완료 (확장자 필터링 적용)"
