#!/bin/bash
# ==============================================================================
# Script Name : main.sh
# Description : KSH to Bash 마이그레이션 전체 오케스트레이션 엔진
# ==============================================================================
set -eo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PRJ_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

export BASE_DIR="$PRJ_ROOT"

# 1. Config 선로드 (CLI 인자 미지정 시 기본값 활용)
CONF_FILE="$PRJ_ROOT/config/migration.conf"
if [ -f "$CONF_FILE" ]; then
    # shellcheck disable=SC1090
    source "$CONF_FILE"
fi

# 2. CLI 옵션 파싱
POSITIONAL_ARGS=()
DEBUG_MODE=0
EXEC_MODE=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        -d|--debug)
            DEBUG_MODE=1
            shift
            ;;
        -r|--run)
            EXEC_MODE="RUN"
            shift
            ;;
        -l|--log)
            EXEC_MODE="LOG"
            shift
            ;;
        -*)
            echo "  🚨 [ERROR] 알 수 없는 옵션입니다: $1" >&2
            echo "Usage: $0 {-l [-d] | -r} [SRC_DIR] [DST_DIR]" >&2
            exit 1
            ;;
        *)
            POSITIONAL_ARGS+=("$1")
            shift
            ;;
    esac
done

set -- "${POSITIONAL_ARGS[@]}"
ARG_SRC="${1:-${SRC_DIR:-}}"
ARG_DST="${2:-${DST_DIR:-}}"

export DEBUG_MODE
export EXEC_MODE

source "$SCRIPT_DIR/common_logger.sh"
set_uncaught_exception_handler

if [ -z "$EXEC_MODE" ] || [ -z "$ARG_SRC" ]; then
    echo "Usage: $0 {-l [-d] | -r} <SRC_DIR> [DST_DIR]" >&2
    throw_exception "ERR_ARG_0001" "실행 모드(-l/-r) 또는 원본 경로(SRC_DIR) 누락"
fi

if [ "$EXEC_MODE" = "RUN" ] && [ -z "$ARG_DST" ]; then
    echo "Usage: $0 -r <SRC_DIR> <DST_DIR>" >&2
    throw_exception "ERR_ARG_0001" "RUN 모드(-r) 실행 시 목적지 경로(DST_DIR)가 필요합니다."
fi

OUT_EXT="${outputFileExtnd:-dat}"
TIMESTAMP=$(date "+%Y%m%d_%H%M%S")
LOG_DIR="$PRJ_ROOT/logs"
mkdir -p "$LOG_DIR"
export LOG_FILE="$LOG_DIR/pipeline_execution_${TIMESTAMP}.log"

REPORT_1_CSV="$LOG_DIR/migration_diff_report_${TIMESTAMP}.${OUT_EXT}"
REPORT_2_CSV="$LOG_DIR/syntax_error_report_${TIMESTAMP}.${OUT_EXT}"

# 이전 디버그 실행 잔재가 섞이지 않도록 임시 작업 공간 깨끗이 초기화
WORK_DIR="$PRJ_ROOT/tmp_report_test"
rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR"

echo "==================================================="
echo "  [${EXEC_MODE} MODE] 파이프라인 프로세스 시작"
echo "  - SRC DIR   : $ARG_SRC"
[ "$EXEC_MODE" = "RUN" ] && echo "  - DST DIR   : $ARG_DST"
echo "  - DEBUG MODE: $([ "$DEBUG_MODE" = "1" ] && echo "ENABLED" || echo "DISABLED")"
echo "  - LOG FILE  : $LOG_FILE"
echo "  - REPORT EXT: .$OUT_EXT"
echo "==================================================="

bash "$SCRIPT_DIR/01_sync_dir.sh" "$ARG_SRC" "$WORK_DIR"
bash "$SCRIPT_DIR/02_convert_file.sh" "$WORK_DIR"
bash "$SCRIPT_DIR/04_write_log.sh" "$ARG_SRC" "$WORK_DIR" "$REPORT_1_CSV"
bash "$SCRIPT_DIR/03_check_syntax.sh" "$ARG_SRC" "$WORK_DIR" "$REPORT_2_CSV"

if [ "$EXEC_MODE" = "RUN" ]; then
    echo "▶ [PHASE 5] 타겟 디렉터리로 최종 마이그레이션 적용 중..."
    mkdir -p "$ARG_DST"
    rm -f "$WORK_DIR/_compiled_rules.sed"
    cp -a "$WORK_DIR"/. "$ARG_DST"/
    log_info "타겟 디렉터리 동기화 완료: $ARG_DST"
fi

echo "==================================================="
echo "  [리포트 및 로그 추출 완료]"
echo "  - 실행 로그 파일: $LOG_FILE"
echo "  - 1번 장표 파일 : $REPORT_1_CSV"
echo "  - 2번 장표 파일 : $REPORT_2_CSV"

if [ "$DEBUG_MODE" -ne 1 ]; then
    rm -rf "$WORK_DIR"
    echo "  - 임시 작업 공간: 자동 삭제됨 (Cleaned up)"
else
    echo "  - 임시 작업 공간: 보존됨 (-d 모드 적용: $WORK_DIR)"
fi
echo "==================================================="
