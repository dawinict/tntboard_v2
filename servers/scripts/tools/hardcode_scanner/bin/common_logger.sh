#!/bin/bash
# ==============================================================================
# Script Name : common_logger.sh
# Description : 전역 환경 변수(export) 기반 공통 로거 및 10대 전역 에러 정책 핸들러
# ==============================================================================

export DEBUG_MODE="${DEBUG_MODE:-0}"
export LOG_LEVEL="${LOG_LEVEL:-INFO}"

# 로그 파일 기록용 내부 함수
_write_log() {
    local level="$1"
    shift
    if [ -n "$LOG_FILE" ]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] [$level] [${SCRIPT_TAG:-MAIN}] $*" >> "$LOG_FILE"
    fi
}

log_info()  { 
    echo "  [PASS ][${SCRIPT_TAG:-LOG}] $*"
    _write_log "INFO" "$*"
}

log_debug() {
    if [ "${DEBUG_MODE:-0}" -eq 1 ] || [[ "${LOG_LEVEL^^}" == "DEBUG" ]]; then
        echo "  [DBUG ][${SCRIPT_TAG:-LOG}] $*"
        _write_log "DEBUG" "$*"
    fi
}

log_warn()  { 
    echo "  ⚠️ [WARN ][${SCRIPT_TAG:-LOG}] $*" >&2
    _write_log "WARN" "$*"
}

log_error() { 
    echo "  🚨 [ERROR][${SCRIPT_TAG:-LOG}] $*" >&2
    _write_log "ERROR" "$*"
}

# 전역 에러 정책 매트릭스 (Error Policy Matrix)
handle_exception() {
    local err_code="$1"
    local context_data="$2"
    local err_stream="$3"

    local log_level="WARN"
    local post_action="CONTINUE"
    local msg="알 수 없는 시스템 예외가 발생했습니다."

    case "$err_code" in
        # [00] 메인 CLI 및 환경변수
        ERR_ARG_0001) log_level="FATAL"; post_action="HALT"; msg="필수 CLI 옵션(-l/-r) 또는 대상 경로 인자가 누락되었습니다." ;;
        ERR_CFG_0002) log_level="WARN"; post_action="CONTINUE"; msg="설정 파일(migration.conf)을 찾을 수 없어 기본값을 사용합니다." ;;
        # [01] Phase 1 파일 동기화 (레드팀 요청: HALT로 격상)
        ERR_SYS_0101) log_level="FATAL"; post_action="HALT"; msg="파일 동기화 중 일부 OS 예외가 포획되었습니다." ;;
        ERR_SYS_0102) log_level="FATAL"; post_action="HALT"; msg="지정한 디렉터리 경로가 존재하지 않거나 유효하지 않습니다." ;;
        # [02] Phase 2 SED 치환
        ERR_RULE_0201) log_level="FATAL"; post_action="HALT"; msg="적용할 SED 룰 파일(*.rules)이 존재하지 않습니다." ;;
        ERR_SED_0202) log_level="FATAL"; post_action="HALT"; msg="SED 규칙 파일 파싱 또는 컴파일 중 치명적 구문 오류가 발생했습니다." ;;
        ERR_SED_0203) log_level="WARN"; post_action="CONTINUE"; msg="개별 파일 SED 치환 적용 중 쓰기 권한/OS 에러가 발생했습니다." ;;
        # [04] Phase 3 Diff 대조 (1번 장표)
        ERR_DIFF_0401) log_level="WARN"; post_action="CONTINUE"; msg="Diff 보고서 대조 중 라인 분석 예외가 포획되었습니다." ;;
        ERR_CSV_0402) log_level="FATAL"; post_action="HALT"; msg="1번 장표(migration_diff_report.csv) 생성 또는 쓰기 실패." ;;
        # [03] Phase 4 문법 검사 (2번 장표)
        ERR_SYN_0301) log_level="WARN"; post_action="CONTINUE"; msg="Bash 문법 오류(bash -n) 구문이 감지되었습니다." ;;
        ERR_CSV_0302) log_level="FATAL"; post_action="HALT"; msg="2번 장표(syntax_error_report.csv) 생성 또는 쓰기 실패." ;;
        *) log_level="ERROR"; post_action="CONTINUE"; msg="미정의 전역 에러 코드: $err_code" ;;
    esac

    if [ "$log_level" == "FATAL" ] || [ "$log_level" == "ERROR" ]; then
        log_error "[$err_code] $msg ($context_data)"
    else
        log_warn "[$err_code] $msg ($context_data)"
    fi

    if [ "${DEBUG_MODE:-0}" -eq 1 ] && [ -n "$err_stream" ] && [ -s "$err_stream" ]; then
        echo "  --- [Exception Stack Trace (-d)] ---" >&2
        sed 's/^/  [ERR-DUMP] /' "$err_stream" >&2
        [ -n "$LOG_FILE" ] && sed 's/^/[ERR-DUMP] /' "$err_stream" >> "$LOG_FILE"
    fi

    if [ "$post_action" == "HALT" ]; then
        exit 1
    fi
    return 1
}

throw_exception() {
    local err_code="$1"
    local context_data="$2"
    handle_exception "$err_code" "$context_data" ""
}

try_with_code() {
    local err_code="$1"
    local task_name="$2"
    shift 2
    local err_buf
    err_buf=$(mktemp)

    if ! "$@" 2> "$err_buf"; then
        handle_exception "$err_code" "$task_name" "$err_buf"
        rm -f "$err_buf"
        return 1
    fi
    rm -f "$err_buf"
    return 0
}

_on_uncaught_exit() {
    local exit_code="$1"
    if [ "$exit_code" -ne 0 ]; then
        log_error "스크립트 비정상 중단 (Exit Code: $exit_code)"
    fi
}

set_uncaught_exception_handler() {
    trap '_on_uncaught_exit $?' EXIT
}

log_progress() {
    local phase="$1"
    local message="$2"
    local mode="${3:-INLINE}"

    if [ "$DEBUG_MODE" = "1" ] || [ "$mode" = "NEWLINE" ]; then
        log_info "PROC:$phase: $message"
    else
        printf "\r  [PROC ][%s] %-50s\033[K" "$phase" "$message" >&2
    fi
}

log_progress_end() {
    if [ "${DEBUG_MODE:-0}" != "1" ]; then
        echo "" >&2
    fi
    return 0
}
