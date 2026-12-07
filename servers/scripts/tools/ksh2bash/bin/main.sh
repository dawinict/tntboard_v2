#!/bin/bash

# 1. 옵션 파싱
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
      shift
      ;;
    *)
      POSITIONAL_ARGS+=("$1")
      shift
      ;;
  esac
done

set -- "${POSITIONAL_ARGS[@]}"
ARG_SRC="$1"
ARG_DST="$2"

if [ -z "$EXEC_MODE" ] || [ -z "$ARG_SRC" ]; then
    echo "Usage: $0 {-l|-r} <SRC_DIR> [DST_DIR] [-d]" >&2
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PRJ_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

export DEBUG_MODE
export EXEC_MODE
export BASE_DIR="$PRJ_ROOT"

# Config 로드 및 확장자 세팅 (기본값 dat)
CONF_FILE="$PRJ_ROOT/config/migration.conf"
if [ -f "$CONF_FILE" ]; then
    source "$CONF_FILE"
fi

OUT_EXT="${outputFileExtnd:-"dat"}"

source "$SCRIPT_DIR/common_logger.sh"

TIMESTAMP=$(date "+%Y%m%d_%H%M%S")
LOG_DIR="$PRJ_ROOT/logs"
mkdir -p "$LOG_DIR"
export LOG_FILE="$LOG_DIR/pipeline_execution_${TIMESTAMP}.log"

REPORT_1_CSV="$LOG_DIR/migration_diff_report_${TIMESTAMP}.${OUT_EXT}"
REPORT_2_CSV="$LOG_DIR/syntax_error_report_${TIMESTAMP}.${OUT_EXT}"

WORK_DIR="$PRJ_ROOT/tmp_report_test"

echo "==================================================="
echo "  [${EXEC_MODE} MODE] 파이프라인 프로세스 시작"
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
    if [ -z "$ARG_DST" ]; then
        handle_exception "ERR_ARG_0001" "FATAL" "MAIN" "RUN 모드 실행 시 목적지 경로(Target Dir)가 필요합니다."
    fi
    mkdir -p "$ARG_DST"
    cp -rp "$WORK_DIR"/* "$ARG_DST"/
    echo "  [PASS ][05] 타겟 디렉터리 동기화 완료: $ARG_DST"
fi

echo "==================================================="
echo "  [리포트 및 로그 추출 완료]"
echo "  - 실행 로그 파일: $LOG_FILE"
echo "  - 1번 장표 파일 : $REPORT_1_CSV"
echo "  - 2번 장표 파일 : $REPORT_2_CSV"

# [핵심 추가] 디버그 모드가 아닐 때 임시 디렉터리 자동 삭제
if [ "$DEBUG_MODE" -ne 1 ]; then
    rm -rf "$WORK_DIR"
    echo "  - 임시 작업 공간: 자동 삭제됨 (Cleaned up)"
else
    echo "  - 임시 작업 공간: 보존됨 (-d 모드 적용)"
fi
echo "==================================================="
