#!/usr/bin/env bash

# 모든 파이프라인 스크립트가 같은 DB 설정, 클라이언트 탐색, 임시파일 정책을 사용하도록 모은다.
CA_SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
CA_SERVER_DIR="$(cd -- "${CA_SCRIPT_DIR}/../.." && pwd -P)"
CA_PROJECT_DIR="$(cd -- "${CA_SERVER_DIR}/.." && pwd -P)"

# 진행 메시지는 화면과 실행 로그에 함께 남기며 접속 비밀번호와 소스 본문은 기록하지 않는다.
ca_info() { printf '[%s] [INFO] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*"; }
ca_warn() { printf '[%s] [WARN] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*" >&2; }
ca_error() { printf '[%s] [ERROR] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*" >&2; }

# 로그 경로는 설정할 수 있고, 기본값은 스크립트 디렉터리의 logs 하위다.
ca_init_logging() {
    local log_dir="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
    local log_date

    if [[ "$log_dir" == [A-Za-z]:\\* ]] && command -v cygpath >/dev/null 2>&1; then
        log_dir="$(cygpath -u "$log_dir")"
    fi
    if ! mkdir -p -- "$log_dir"; then
        printf '[ERROR] 로그 디렉터리를 만들 수 없습니다: %s\n' "$log_dir" >&2
        return 1
    fi

    log_date="$(date '+%Y%m%d')" || {
        printf '[ERROR] 로그 파일 날짜를 확인하지 못했습니다.\n' >&2
        return 1
    }
    CA_LOG_FILE="${log_dir%/}/code-analysis_${log_date}.log"
    umask 077
    if ! touch -- "$CA_LOG_FILE"; then
        printf '[ERROR] 실행 로그 파일을 열 수 없습니다: %s\n' "$CA_LOG_FILE" >&2
        return 1
    fi

    exec > >(tee -a "$CA_LOG_FILE") 2>&1
    ca_info "실행 로그 파일: $CA_LOG_FILE"
}

# 추적되지 않은 명령 실패도 발생한 스크립트 행과 종료 코드로 남긴다.
ca_unexpected_error() {
    local exit_code="$1"
    local line_number="$2"
    ca_error "예상하지 못한 명령 실패: script=${0##*/}, line=${line_number}, exit=${exit_code}"
}

# 운영자가 지정한 설정을 우선하고, 저장소 안의 문서화된 위치만 차례대로 확인한다.
ca_load_config() {
    local candidate=""
    local candidates=()

    if [[ -n "${CODE_ANALYSIS_CONFIG:-}" ]]; then
        candidates+=("$CODE_ANALYSIS_CONFIG")
    else
        candidates+=(
            "${CA_SCRIPT_DIR}/config/config.conf"
            "${CA_SERVER_DIR}/config/config.conf"
            "${CA_PROJECT_DIR}/config/config.conf"
        )
    fi

    for candidate in "${candidates[@]}"; do
        if [[ -f "$candidate" ]]; then
            # 설정은 운영자가 작성한 신뢰 가능한 Bash 변수 파일이어야 한다.
            # eslint-disable-next-line no-eval
            source "$candidate"
            CA_CONFIG_FILE="$candidate"
            return 0
        fi
    done

    if [[ -n "${CODE_ANALYSIS_CONFIG:-}" ]]; then
        printf '[ERROR] 지정한 설정 파일을 찾을 수 없습니다: %s\n' "${CODE_ANALYSIS_CONFIG}" >&2
        return 1
    fi

    # 별도 파일 없이 환경변수로 값을 전달하는 배포도 허용한다.
    CA_CONFIG_FILE=""
    return 0
}

# 클라이언트는 PATH, 알려진 설치 경로, 설정값 순으로 찾고 디스크 전체 검색은 하지 않는다.
ca_find_db_client() {
    local candidate=""
    local os_name
    local known_paths=()

    for candidate in mariadb mysql mariadb.exe mysql.exe; do
        if command -v "$candidate" >/dev/null 2>&1; then
            CA_DB_CLIENT="$(command -v "$candidate")"
            ca_info "DB 클라이언트 발견 (PATH): $CA_DB_CLIENT"
            return 0
        fi
    done

    os_name="$(uname -s 2>/dev/null || printf 'unknown')"
    case "$os_name" in
        MINGW*|MSYS*|CYGWIN*)
            known_paths=(
                "/c/Program Files/MariaDB 11.6/bin/mariadb.exe"
                "/c/Program Files/MariaDB 11.4/bin/mariadb.exe"
                "/c/Program Files/MariaDB 11.2/bin/mariadb.exe"
                "/c/Program Files/MariaDB 11.0/bin/mariadb.exe"
                "/c/Program Files/MariaDB 10.11/bin/mariadb.exe"
                "/c/Program Files/MariaDB 10.6/bin/mariadb.exe"
                "/c/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe"
                "/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe"
            )
            ;;
        *)
            known_paths=(
                "/usr/bin/mariadb"
                "/usr/bin/mysql"
                "/usr/local/bin/mariadb"
                "/usr/local/bin/mysql"
            )
            ;;
    esac

    for candidate in "${known_paths[@]}"; do
        if [[ -x "$candidate" ]]; then
            CA_DB_CLIENT="$candidate"
            ca_info "DB 클라이언트 발견 (알려진 경로): $CA_DB_CLIENT"
            return 0
        fi
    done

    if [[ -n "${MYSQL_CMD:-}" ]]; then
        candidate="$MYSQL_CMD"
        if [[ "$candidate" == [A-Za-z]:\\* ]] && command -v cygpath >/dev/null 2>&1; then
            candidate="$(cygpath -u "$candidate")"
        fi
        if [[ -x "$candidate" ]]; then
            CA_DB_CLIENT="$candidate"
            ca_info "DB 클라이언트 발견 (설정값): $CA_DB_CLIENT"
            return 0
        fi
        if command -v "$candidate" >/dev/null 2>&1; then
            CA_DB_CLIENT="$(command -v "$candidate")"
            ca_info "DB 클라이언트 발견 (설정값): $CA_DB_CLIENT"
            return 0
        fi
        ca_error "MYSQL_CMD에 지정한 실행 파일을 찾을 수 없습니다: $MYSQL_CMD"
        return 1
    fi

    ca_error "MariaDB/MySQL 클라이언트를 찾지 못했습니다. PATH, 알려진 설치 경로, MYSQL_CMD 설정을 확인해 주세요."
    return 1
}

# DB 접속정보는 명령행 인자에 비밀번호를 싣지 않도록 권한 제한 임시 옵션 파일로 전달한다.
ca_escape_option_value() {
    local value="$1"
    value="${value//\\/\\\\}"
    value="${value//\"/\\\"}"
    value="${value//$'\n'/\\n}"
    value="${value//$'\r'/\\r}"
    printf '%s' "$value"
}

# 실행마다 전용 임시 디렉터리를 만들고 종료 시 이 경로만 정리한다.
ca_prepare_temp() {
    umask 077
    CA_TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/code-analysis.XXXXXX")" || {
        ca_error "임시 작업 디렉터리를 만들지 못했습니다."
        return 1
    }
    CA_DB_DEFAULTS_FILE="${CA_TEMP_DIR}/client.cnf"
    CA_SQL_FILE="${CA_TEMP_DIR}/transaction.sql"
}

# 설정값과 환경변수를 검증한 다음, 각 클라이언트 호출이 공유할 접속 파일을 만든다.
ca_prepare_database() {
    local escaped_host escaped_port escaped_user escaped_password
    local escaped_database

    if [[ -z "${DB_HOST:-}" || -z "${DB_PORT:-}" ||
          -z "${DB_USER:-}" || -z "${DB_NAME:-}" ]]; then
        ca_error "DB_HOST, DB_PORT, DB_USER, DB_NAME 설정이 필요합니다."
        return 1
    fi
    if [[ ! "$DB_PORT" =~ ^[0-9]+$ ]] || (( DB_PORT < 1 || DB_PORT > 65535 )); then
        ca_error "DB_PORT는 1부터 65535 사이의 숫자여야 합니다."
        return 1
    fi
    if [[ "${DB_HOST}${DB_USER}${DB_NAME}" == *$'\n'* ||
          "${DB_HOST}${DB_USER}${DB_NAME}" == *$'\r'* ]]; then
        ca_error "DB 접속 설정에 줄바꿈 문자를 사용할 수 없습니다."
        return 1
    fi

    escaped_host="$(ca_escape_option_value "$DB_HOST")"
    escaped_port="$(ca_escape_option_value "$DB_PORT")"
    escaped_user="$(ca_escape_option_value "$DB_USER")"
    escaped_password="$(ca_escape_option_value "${DB_PASS:-}")"
    escaped_database="$(ca_escape_option_value "$DB_NAME")"
    ca_info "DB 대상: host=${DB_HOST}, port=${DB_PORT}, user=${DB_USER}, database=${DB_NAME}"

    {
        printf '[client]\n'
        printf 'host="%s"\n' "$escaped_host"
        printf 'port="%s"\n' "$escaped_port"
        printf 'user="%s"\n' "$escaped_user"
        printf 'password="%s"\n' "$escaped_password"
        printf 'default-character-set=utf8mb4\n'
    } > "$CA_DB_DEFAULTS_FILE"

    CA_DB_NAME="$DB_NAME"
}

# 모든 SQL 호출이 동일한 권한 제한 옵션 파일과 대상 데이터베이스를 사용한다.
ca_db() {
    "$CA_DB_CLIENT" \
        "--defaults-extra-file=${CA_DB_DEFAULTS_FILE}" \
        --default-character-set=utf8mb4 \
        "$@" "$CA_DB_NAME"
}

# 텍스트 값은 Base64 SQL 표현식으로 인코딩해 따옴표, 역슬래시, 줄바꿈을 안전하게 보존한다.
ca_sql_text() {
    local encoded
    encoded="$(printf '%s' "$1" | base64 | tr -d '\r\n')" || return 1
    printf "CONVERT(FROM_BASE64('%s') USING utf8mb4)" "$encoded"
}

# 실제 DML 전에 모든 입력/파싱 단계가 끝나도록 생성된 SQL 파일만 DB에 전달한다.
ca_execute_sql_file() {
    ca_info "DB 반영을 시작합니다."
    ca_db < "$CA_SQL_FILE"
}

# 자식 스크립트가 호출하는 정리는 해당 실행에서 만든 임시 디렉터리만 대상으로 한다.
ca_cleanup() {
    if [[ -n "${CA_TEMP_DIR:-}" && -d "$CA_TEMP_DIR" ]]; then
        rm -rf -- "$CA_TEMP_DIR"
    fi
}
