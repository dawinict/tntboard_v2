#!/usr/bin/env bash

# 기능 2: 업무코드의 수집 로그에 활성 룰을 적용해 종속성 결과를 교체 적재한다.
set -Eeuo pipefail

# 공통 DB 접근, 안전한 SQL 문자열 인코딩, 임시파일 정리를 공유한다.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

# 이 단계에는 업무코드만 전달하며, 원천 로그의 서버/경로 조건은 DB 자료에서 결정한다.
usage() {
    cat <<'USAGE'
사용법:
  parse_dependencies.sh <biz_se_cd>

biz_se_cd:
  파싱할 소스 로그의 업무 코드

DB 접속은 환경변수 또는 config/config.conf 설정을 사용합니다.
USAGE
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
    usage
    exit 0
fi
if (( $# != 1 )); then
    usage >&2
    exit 2
fi

# 설정을 읽은 직후 로그를 켜서 입력 검증과 DB 인증 실패도 파일에 남긴다.
ca_load_config
ca_init_logging
trap 'ca_unexpected_error "$?" "$LINENO"' ERR
ca_info "종속성 파싱 시작: script=${0##*/}, pid=$$"

# 업무코드는 로그 테이블과 공통코드에 사용하는 최대 길이로 제한한다.
BIZ_SE_CD="$1"
if [[ -z "$BIZ_SE_CD" || "$BIZ_SE_CD" == *$'\n'* || "$BIZ_SE_CD" == *$'\r'* ]] ||
   (( ${#BIZ_SE_CD} > 50 )); then
    ca_error "업무코드는 필수이며 50자 이내여야 합니다."
    exit 2
fi
ca_info "파싱 업무코드: ${BIZ_SE_CD}"

# 실행 환경의 클라이언트와 접속 설정을 찾고, 임시 비밀번호 파일은 종료 시 제거한다.
ca_find_db_client
ca_prepare_temp
trap ca_cleanup EXIT
ca_prepare_database
if [[ -z "${TABLE_NAME_REGEX:-}" ]]; then
    TABLE_NAME_REGEX='^T[A-Z][A-Z]{3}[A-Z0-9]{4}$'
fi
if [[ "" =~ $TABLE_NAME_REGEX ]]; then
    :
else
    regex_status=$?
    if (( regex_status == 2 )); then
        ca_error "TABLE_NAME_REGEX 설정이 올바른 정규식이 아닙니다."
        exit 1
    fi
fi

# 룰과 로그의 본문은 Base64로 받아 TSV의 탭/개행이 컬럼 구분을 깨뜨리지 않게 한다.
BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"
RULE_FILE="${CA_TEMP_DIR}/active_rules.tsv"
LOG_FILE="${CA_TEMP_DIR}/business_logs.tsv"
PARSED_FILE="${CA_TEMP_DIR}/parsed_content.txt"

# SELECT 결과는 활성 룰만, 키워드나 설명 문자열은 Base64로 단일 행에 보관한다.
RULE_QUERY="
SELECT rule_id,
       REPLACE(REPLACE(TO_BASE64(target_ext), CHAR(10), ''), CHAR(13), ''),
       REPLACE(REPLACE(TO_BASE64(search_keyword), CHAR(10), ''), CHAR(13), ''),
       REPLACE(REPLACE(TO_BASE64(ref_type), CHAR(10), ''), CHAR(13), '')
  FROM terastream_parse_rules
 WHERE is_active = 'Y'
 ORDER BY rule_id
"
if ! ca_db --batch --skip-column-names --raw -e "$RULE_QUERY" > "$RULE_FILE"; then
    ca_error "활성 파서 룰 조회 DB 요청에 실패했습니다. 위 DB 오류를 확인해 주세요."
    exit 1
fi

# 룰이 없는 상태에서 기존 결과를 지우는 사고를 막는다.
if [[ ! -s "$RULE_FILE" ]]; then
    ca_error "사용 중인 파서 룰이 없습니다. 기존 종속성 결과는 유지했습니다."
    exit 1
fi

# 업무코드에 해당하는 텍스트 파일만 읽으며 NULL 본문은 파싱 불가능하므로 아래에서 오류 처리한다.
LOG_QUERY="
SELECT id,
       LOWER(file_ext),
       REPLACE(REPLACE(TO_BASE64(file_name), CHAR(10), ''), CHAR(13), ''),
       IF(file_content IS NULL, 'NULL',
          REPLACE(REPLACE(TO_BASE64(file_content), CHAR(10), ''), CHAR(13), ''))
  FROM rsync_terastream_logs
 WHERE biz_se_cd = ${BIZ_SQL}
   AND LOWER(file_ext) IN ('sh', 'ts', 'sql')
 ORDER BY id
"
if ! ca_db --batch --skip-column-names --raw -e "$LOG_QUERY" > "$LOG_FILE"; then
    ca_error "업무코드 소스 로그 조회 DB 요청에 실패했습니다. 위 DB 오류를 확인해 주세요."
    exit 1
fi
if [[ ! -s "$LOG_FILE" ]]; then
    ca_error "업무코드 ${BIZ_SE_CD}의 소스 로그가 없습니다. 기존 종속성 결과는 유지했습니다."
    exit 1
fi

# 활성 룰을 메모리 배열로 올려 각 파일마다 반복 DB 호출을 하지 않는다.
declare -a RULE_IDS=()
declare -a RULE_EXTENSIONS=()
declare -a RULE_KEYWORDS=()
declare -a RULE_TYPES=()
while IFS=$'\t' read -r rule_id ext_b64 keyword_b64 type_b64; do
    [[ -n "$rule_id" ]] || continue
    if [[ ! "$rule_id" =~ ^[0-9]+$ || -z "$ext_b64" || -z "$keyword_b64" || -z "$type_b64" ]]; then
        ca_error "파서 룰 조회 결과 형식이 올바르지 않습니다."
        exit 1
    fi
    RULE_IDS+=("$rule_id")
    decoded_extensions="$(printf '%s' "$ext_b64" | base64 -d)"
    decoded_keyword="$(printf '%s' "$keyword_b64" | base64 -d)"
    decoded_type="$(printf '%s' "$type_b64" | base64 -d)"
    if [[ -z "$decoded_extensions" || -z "$decoded_keyword" || -z "$decoded_type" ]]; then
        ca_error "활성 룰 ${rule_id}에 확장자, 키워드, 결과 타입 중 빈 값이 있습니다."
        exit 1
    fi
    if (( ${#decoded_type} > 20 )); then
        ca_error "활성 룰 ${rule_id}의 결과 타입이 종속성 테이블의 20자 제한을 초과합니다."
        exit 1
    fi
    RULE_EXTENSIONS+=("$decoded_extensions")
    RULE_KEYWORDS+=("$decoded_keyword")
    RULE_TYPES+=("$decoded_type")
done < "$RULE_FILE"
if (( ${#RULE_IDS[@]} == 0 )); then
    ca_error "파싱 가능한 활성 룰이 없습니다. 기존 종속성 결과는 유지했습니다."
    exit 1
fi

# 파라미터 키워드 뒤의 등호를 확인하고, 따옴표 값은 닫는 따옴표까지 읽는다.
# 따옴표 값은 구분자 자체를 제외하고 반환하며, 이스케이프된 따옴표는 종료로 취급하지 않는다.
declare -a PARSED_VALUES=()
extract_keyword_values() {
    local keyword="$1"
    local content="$2"
    local cursor=0
    local remaining prefix after_keyword rest
    local match_start position value_start value_end
    local current_char quote_char escaped

    PARSED_VALUES=()
    if [[ -z "$keyword" ]]; then
        ca_warn "빈 탐색 키워드는 건너뜁니다."
        return 0
    fi

    while (( cursor < ${#content} )); do
        remaining="${content:cursor}"
        if [[ "$remaining" != *"$keyword"* ]]; then
            break
        fi

        # Bash 패턴에서 키워드를 리터럴로 취급해 정규식 메타문자도 그대로 찾는다.
        prefix="${remaining%%"$keyword"*}"
        match_start=$((cursor + ${#prefix}))
        after_keyword=$((match_start + ${#keyword}))
        position="$after_keyword"

        # 키워드와 등호 사이의 공백/개행을 허용한다.
        while (( position < ${#content} )); do
            current_char="${content:position:1}"
            case "$current_char" in
                ' ' | $'\t' | $'\r' | $'\n') ((position += 1)) ;;
                *) break ;;
            esac
        done
        if [[ "${content:position:1}" != "=" ]]; then
            cursor="$after_keyword"
            continue
        fi

        # 등호 뒤 공백을 건너뛰어 따옴표/단어의 첫 바이트를 판별한다.
        ((position += 1))
        while (( position < ${#content} )); do
            current_char="${content:position:1}"
            case "$current_char" in
                ' ' | $'\t' | $'\r' | $'\n') ((position += 1)) ;;
                *) break ;;
            esac
        done
        if (( position >= ${#content} )); then
            break
        fi

        quote_char="${content:position:1}"
        if [[ "$quote_char" == '"' || "$quote_char" == "'" ]]; then
            value_start=$((position + 1))
            value_end=-1
            escaped=0
            for ((position=value_start; position<${#content}; position++)); do
                current_char="${content:position:1}"
                if (( escaped )); then
                    escaped=0
                    continue
                fi
                if [[ "$current_char" == "\\" ]]; then
                    escaped=1
                    continue
                fi
                if [[ "$current_char" == "$quote_char" ]]; then
                    value_end="$position"
                    break
                fi
            done

            # 닫는 따옴표가 없는 불완전 값은 등록하지 않고 해당 룰을 계속 검사한다.
            if (( value_end < 0 )); then
                ca_warn "닫는 따옴표가 없는 값은 건너뜁니다. 키워드: ${keyword}"
                break
            fi
            PARSED_VALUES+=("${content:value_start:value_end-value_start}")
            cursor=$((value_end + 1))
        else
            # 따옴표 없는 값은 공백/탭/줄바꿈/세미콜론 앞까지만 단어로 추출한다.
            value_start="$position"
            while (( position < ${#content} )); do
                current_char="${content:position:1}"
                case "$current_char" in
                    ' ' | $'\t' | $'\r' | $'\n' | ';') break ;;
                    *) ((position += 1)) ;;
                esac
            done
            value_end="$position"
            if (( value_end > value_start )); then
                PARSED_VALUES+=("${content:value_start:value_end-value_start}")
            fi
            cursor="$position"
        fi
    done
}

# 일반 파라미터 룰은 같은 결과 타입의 키워드를 |로 묶어 한 룰로 처리한다.
extract_or_keyword_values() {
    local keyword_list="$1"
    local content="$2"
    local keyword
    local -a keywords=()
    local -a combined_values=()

    IFS='|' read -r -a keywords <<< "$keyword_list"
    for keyword in "${keywords[@]}"; do
        keyword="${keyword#"${keyword%%[![:space:]]*}"}"
        keyword="${keyword%"${keyword##*[![:space:]]}"}"
        [[ -n "$keyword" ]] || continue
        extract_keyword_values "$keyword" "$content"
        combined_values+=("${PARSED_VALUES[@]}")
    done
    PARSED_VALUES=("${combined_values[@]}")
}

# table 룰의 OR 키워드 뒤에 있는 SQL 식별자 또는 인용된 경로를 추출한다.
extract_table_values() {
    local keyword_list="$1"
    local content="$2"
    local cursor=0 keyword keyword_lower content_lower
    local position after_keyword previous_char next_char
    local value_start value_end current_char quote_char escaped
    local -a keywords=()

    PARSED_VALUES=()
    IFS='|' read -r -a keywords <<< "$keyword_list"
    content_lower="${content,,}"

    while (( cursor < ${#content} )); do
        local found=0
        for keyword in "${keywords[@]}"; do
            keyword="${keyword#"${keyword%%[![:space:]]*}"}"
            keyword="${keyword%"${keyword##*[![:space:]]}"}"
            [[ -n "$keyword" ]] || continue
            keyword_lower="${keyword,,}"
            if [[ "${content_lower:cursor:${#keyword}}" != "$keyword_lower" ]]; then
                continue
            fi

            previous_char=""
            next_char=""
            (( cursor > 0 )) && previous_char="${content:cursor-1:1}"
            after_keyword=$((cursor + ${#keyword}))
            (( after_keyword < ${#content} )) && next_char="${content:after_keyword:1}"
            if [[ "$previous_char" =~ [[:alnum:]_] || "$next_char" =~ [[:alnum:]_] ]]; then
                continue
            fi

            value_start="$after_keyword"
            if [[ "$next_char" == "=" ]]; then
                ((value_start += 1))
            fi
            while (( value_start < ${#content} )); do
                current_char="${content:value_start:1}"
                case "$current_char" in
                    ' ' | $'\t' | $'\r' | $'\n') ((value_start += 1)) ;;
                    *) break ;;
                esac
            done
            if (( value_start >= ${#content} )) ||
               [[ "${content:value_start:1}" == "(" ]]; then
                cursor="$after_keyword"
                found=1
                break
            fi

            quote_char="${content:value_start:1}"
            if [[ "$quote_char" == '"' || "$quote_char" == "'" || "$quote_char" == '`' ]]; then
                value_start=$((value_start + 1))
                value_end=-1
                escaped=0
                for ((position=value_start; position<${#content}; position++)); do
                    current_char="${content:position:1}"
                    if (( escaped )); then
                        escaped=0
                        continue
                    fi
                    if [[ "$current_char" == "\\" ]]; then
                        escaped=1
                        continue
                    fi
                    if [[ "$current_char" == "$quote_char" ]]; then
                        value_end="$position"
                        break
                    fi
                done
                if (( value_end < 0 )); then
                    ca_warn "닫는 따옴표가 없는 테이블 룰 값은 건너뜁니다. 키워드: ${keyword}"
                    cursor="$after_keyword"
                    found=1
                    break
                fi
                if (( value_end > value_start )); then
                    PARSED_VALUES+=("${content:value_start:value_end-value_start}")
                fi
                cursor=$((value_end + 1))
            else
                value_end="$value_start"
                while (( value_end < ${#content} )); do
                    current_char="${content:value_end:1}"
                    case "$current_char" in
                        ' ' | $'\t' | $'\r' | $'\n' | ';' | ',' | '(' | ')') break ;;
                        *) ((value_end += 1)) ;;
                    esac
                done
                if (( value_end > value_start )); then
                    PARSED_VALUES+=("${content:value_start:value_end-value_start}")
                fi
                cursor="$value_end"
            fi
            found=1
            break
        done
        (( found )) || ((cursor += 1))
    done
}

# INSERT 문을 묶어 대량 결과도 DB에 적은 횟수로 전달한다.
INSERT_BATCH_SIZE=500
BATCH_COUNT=0
RESULT_COUNT=0
APPLICABLE_RULE_COUNT=0
PROCESSED_LOG_COUNT=0

# 결과 교체문은 모든 로그/룰 파싱이 성공한 뒤에만 실행될 수 있도록 임시 SQL로 먼저 만든다.
printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
printf 'DELETE D\n  FROM rsync_terastream_deps D\n  JOIN rsync_terastream_logs L ON L.id = D.log_id\n WHERE L.biz_se_cd = %s;\n' \
    "$BIZ_SQL" >> "$CA_SQL_FILE"

while IFS=$'\t' read -r log_id file_ext filename_b64 content_b64; do
    [[ -n "$log_id" ]] || continue
    if [[ ! "$log_id" =~ ^[0-9]+$ || -z "$file_ext" || -z "$filename_b64" ]]; then
        ca_error "소스 로그 조회 결과 형식이 올바르지 않습니다."
        exit 1
    fi
    if [[ "$content_b64" == "NULL" ]]; then
        ca_error "로그 ID ${log_id}의 파일 본문이 비어 있어 파싱을 중단합니다."
        exit 1
    fi

    filename="$(printf '%s' "$filename_b64" | base64 -d)"
    if ! printf '%s' "$content_b64" | base64 -d > "$PARSED_FILE"; then
        ca_error "로그 ID ${log_id} (${filename})의 Base64 본문을 복원하지 못했습니다."
        exit 1
    fi
    content="$(<"$PARSED_FILE")"
    file_ext="${file_ext,,}"

    # 각 파일과 각 룰의 조합마다 seen 집합을 새로 만들어 교차 룰 결과는 합치지 않는다.
    for ((rule_index=0; rule_index<${#RULE_IDS[@]}; rule_index++)); do
        target_ext="${RULE_EXTENSIONS[rule_index]//[[:space:]]/}"
        case ",${target_ext,,}," in
            *,"${file_ext}",*) ;;
            *) continue ;;
        esac

        ((APPLICABLE_RULE_COUNT += 1))
        keyword="${RULE_KEYWORDS[rule_index]}"
        ref_type="${RULE_TYPES[rule_index]}"
        if [[ "$ref_type" == "table" ]]; then
            extract_table_values "$keyword" "$content"
        else
            extract_or_keyword_values "$keyword" "$content"
        fi
        declare -A SEEN_TARGETS=()

        for ref_target in "${PARSED_VALUES[@]}"; do
            [[ -n "$ref_target" ]] || continue
            result_type="$ref_type"
            dedupe_key="${ref_target,,}"
            if [[ "$ref_type" == "ts_call" && "${keyword,,}" == "projectname" ]]; then
                # PROJECTNAME is a project path; hierarchy resolution uses only its directory name.
                ref_target="${ref_target//\\//}"
                while [[ "$ref_target" == */ ]]; do
                    ref_target="${ref_target%/}"
                done
                ref_target="${ref_target##*/}"
                if [[ -z "$ref_target" ]]; then
                    ca_warn "PROJECTNAME 경로에서 프로젝트명을 추출하지 못해 건너뜁니다. 로그 ID: ${log_id}"
                    continue
                fi
                dedupe_key="${ref_target,,}"
            elif [[ "$ref_type" == "ts_call" && "$keyword" == ".cmd" ]]; then
                if [[ "$ref_target" =~ ([[:alnum:]_.-]+\.(ts|sh)) ]]; then
                    ref_target="${BASH_REMATCH[1]}"
                    result_type="${BASH_REMATCH[2]}_call"
                    dedupe_key="${ref_target,,}"
                else
                    continue
                fi
            fi
            if [[ "$ref_type" == "table" ]]; then
                table_candidate="${ref_target##*.}"
                table_candidate="${table_candidate^^}"
                if [[ "$table_candidate" =~ $TABLE_NAME_REGEX ]]; then
                    result_type="table"
                    dedupe_key="${table_candidate,,}"
                elif [[ "$ref_target" == *"/"* || "$ref_target" == *"\\"* ]]; then
                    result_type="other"
                    dedupe_key="${ref_target,,}"
                else
                    continue
                fi
            fi
            if (( ${#ref_target} > 200 )); then
                ca_error "로그 ID ${log_id}의 추출값이 종속성 테이블의 200자 제한을 초과합니다."
                exit 1
            fi

            # 같은 파일의 같은 룰에서만 ref_target 중복을 제거하고 다른 룰의 동일 값은 보존한다.
            if [[ -n "${SEEN_TARGETS["$dedupe_key"]+present}" ]]; then
                continue
            fi
            SEEN_TARGETS["$dedupe_key"]=1

            target_sql="$(ca_sql_text "$ref_target")"
            type_sql="$(ca_sql_text "$result_type")"
            if (( BATCH_COUNT == 0 )); then
                printf 'INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, synced_at)\nVALUES\n' \
                    >> "$CA_SQL_FILE"
            else
                printf ',\n' >> "$CA_SQL_FILE"
            fi
            printf '    (%s, %s, %s, NOW())' "$log_id" "$target_sql" "$type_sql" >> "$CA_SQL_FILE"

            ((BATCH_COUNT += 1))
            ((RESULT_COUNT += 1))
            if (( BATCH_COUNT >= INSERT_BATCH_SIZE )); then
                printf ';\n' >> "$CA_SQL_FILE"
                BATCH_COUNT=0
            fi
        done
        unset SEEN_TARGETS
    done

    ((PROCESSED_LOG_COUNT += 1))
    if (( PROCESSED_LOG_COUNT % 100 == 0 )); then
        ca_info "파싱 진행: ${PROCESSED_LOG_COUNT}개 파일"
    fi
done < "$LOG_FILE"

# 업무코드 로그에 적용 가능한 룰이 없으면 기존 결과를 삭제하지 않고 오류로 알린다.
if (( APPLICABLE_RULE_COUNT == 0 )); then
    ca_error "업무코드 파일 확장자와 일치하는 활성 룰이 없습니다. 기존 종속성 결과는 유지했습니다."
    exit 1
fi
if (( BATCH_COUNT > 0 )); then
    printf ';\n' >> "$CA_SQL_FILE"
fi
printf 'COMMIT;\n' >> "$CA_SQL_FILE"

# 마지막 단계에서만 업무코드의 기존 결과를 지우고 새 결과를 트랜잭션으로 교체한다.
ca_info "업무코드 ${BIZ_SE_CD}: ${PROCESSED_LOG_COUNT}개 파일, ${RESULT_COUNT}개 종속성 결과 반영"
if ! ca_execute_sql_file; then
    ca_error "종속성 DB 반영에 실패했습니다. 위 DB 오류와 접속 정보를 확인해 주세요."
    exit 1
fi
ca_info "룰 기반 종속성 파싱이 완료되었습니다."
