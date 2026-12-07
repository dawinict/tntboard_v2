#!/usr/bin/env bash

CA_SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
CA_SERVER_DIR="$(cd -- "${CA_SCRIPT_DIR}/../.." && pwd -P)"
CA_PROJECT_DIR="$(cd -- "${CA_SERVER_DIR}/.." && pwd -P)"

ca_info() { printf '[%s] [INFO] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*"; }
ca_warn() { printf '[%s] [WARN] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*" >&2; }
ca_error() { printf '[%s] [ERROR] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*" >&2; }

ca_init_logging() {
    local log_dir="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
    local log_date
    if [[ "$log_dir" == [A-Za-z]:\\* ]] && command -v cygpath >/dev/null 2>&1; then
        log_dir="$(cygpath -u "$log_dir")"
    fi
    mkdir -p -- "$log_dir" || return 1
    log_date="$(date '+%Y%m%d')" || return 1
    CA_LOG_FILE="${log_dir%/}/code-analysis_${log_date}.log"
    umask 077
    touch -- "$CA_LOG_FILE" || return 1
    exec > >(tee -a "$CA_LOG_FILE") 2>&1
    ca_info "실행 로그 파일: $CA_LOG_FILE"
}

ca_unexpected_error() {
    local exit_code="$1"
    local line_number="$2"
    ca_error "예상하지 못한 명령 실패: script=${0##*/}, line=${line_number}, exit=${exit_code}"
}

ca_load_config() {
    local candidates=("${CODE_ANALYSIS_CONFIG:-}" "${CA_SCRIPT_DIR}/config/config.conf" "${CA_SERVER_DIR}/config/config.conf" "${CA_PROJECT_DIR}/config/config.conf")
    for candidate in "${candidates[@]}"; do
        if [[ -n "$candidate" && -f "$candidate" ]]; then
            source "$candidate"
            CA_CONFIG_FILE="$candidate"
            return 0
        fi
    done
    return 0
}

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

ca_escape_option_value() {
    local value="$1"
    value="${value//\\/\\\\}"
    value="${value//\"/\\\"}"
    value="${value//$'\n'/\\n}"
    value="${value//$'\r'/\\r}"
    printf '%s' "$value"
}

ca_prepare_temp() {
    umask 077
    CA_TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/code-analysis.XXXXXX")" || return 1
    CA_DB_DEFAULTS_FILE="${CA_TEMP_DIR}/client.cnf"
}

ca_prepare_database() {
    local escaped_host escaped_port escaped_user escaped_password
    escaped_host="$(ca_escape_option_value "${DB_HOST}")"
    escaped_port="$(ca_escape_option_value "${DB_PORT}")"
    escaped_user="$(ca_escape_option_value "${DB_USER}")"
    escaped_password="$(ca_escape_option_value "${DB_PASS:-}")"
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

ca_db() {
    "$CA_DB_CLIENT" "--defaults-extra-file=${CA_DB_DEFAULTS_FILE}" --default-character-set=utf8mb4 "$@" "$CA_DB_NAME"
}

ca_to_utf8() {
    if command -v iconv >/dev/null 2>&1; then
        local tmp_in
        tmp_in="$(mktemp "${CA_TEMP_DIR:-/tmp}/utf8_in.XXXXXX")"
        cat > "$tmp_in"

        if [[ ! -s "$tmp_in" ]]; then
            rm -f "$tmp_in"
            return 0
        fi

        if iconv -f utf-8 -t utf-8 "$tmp_in" >/dev/null 2>&1; then
            tr -d '\000' < "$tmp_in"
        elif iconv -f cp949 -t utf-8 "$tmp_in" >/dev/null 2>&1; then
            iconv -f cp949 -t utf-8 "$tmp_in" | tr -d '\000'
        else
            tr -d '\000' < "$tmp_in" | iconv -c -f cp949 -t utf-8 2>/dev/null | iconv -c -f utf-8 -t utf-8 2>/dev/null || true
        fi

        rm -f "$tmp_in"
        return 0
    fi
    tr -d '\000'
}

ca_sql_text() {
    local text="$1"
    local converted="$(printf '%s' "$text" | ca_to_utf8)"
    local encoded="$(printf '%s' "$converted" | base64 | tr -d '\r\n')" || return 1
    printf "CONVERT(FROM_BASE64('%s') USING utf8mb4)" "$encoded"
}

ca_execute_sql_file() {
    local target_sql="${1:-$CA_SQL_FILE}"
    local state_action="${2:-DELETE_STATE}"
    local backup_dir="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}/backup"

    ca_info "DB 반영을 시작합니다. (파일: ${target_sql})"
    if ca_db < "$target_sql"; then
        mkdir -p "$backup_dir"
        if [[ "${CA_DEBUG:-0}" == "1" ]]; then
            ca_info "디버그 모드(-d): DB 반영 후 SQL 및 상태 파일을 백업/삭제하지 않고 유지합니다."
        else
            mv "$target_sql" "${backup_dir}/$(basename "$target_sql").$(date +%Y%m%d_%H%M%S).bak" 2>/dev/null || true
            
            if [[ "$state_action" == "DELETE_STATE" && -f "${CA_STATE_FILE:-}" ]]; then
                rm -f "$CA_STATE_FILE"
            fi
        fi
        return 0
    else
        return 1
    fi
}

ca_cleanup() {
    if [[ "${CA_DEBUG:-0}" == "1" ]]; then
        ca_info "디버그 모드(-d): 임시 작업 디렉터리를 보존합니다. 경로: ${CA_TEMP_DIR:-}"
    else
        if [[ -n "${CA_TEMP_DIR:-}" && -d "$CA_TEMP_DIR" ]]; then
            rm -rf -- "$CA_TEMP_DIR"
        fi
    fi
}
