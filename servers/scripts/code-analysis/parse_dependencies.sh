#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

usage() {
    cat <<'USAGE'
사용법:
  parse_dependencies.sh [-d] <biz_se_cd>
옵션:
  -d    디버그 모드. 종료 후 복구 파일을 삭제하지 않음.
USAGE
}

CA_DEBUG=0
while getopts "dh" opt; do
    case "$opt" in
        d) CA_DEBUG=1 ;;
        h) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done
shift $((OPTIND - 1))
if (( $# != 1 )); then usage >&2; exit 2; fi

ca_load_config
ca_init_logging
trap 'ca_unexpected_error "$?" "$LINENO"' ERR
ca_info "종속성 파싱 시작: script=${0##*/}, pid=$$ (디버그: ${CA_DEBUG})"

BIZ_SE_CD="$1"
ca_find_db_client
ca_prepare_temp
trap ca_cleanup EXIT
ca_prepare_database

BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"
LOG_DIR="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
CA_SQL_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${0##*/}.sql"
CA_STATE_FILE="${LOG_DIR%/}/recovery_${BIZ_SE_CD}_${0##*/}.state"
RULE_FILE="${CA_TEMP_DIR}/active_rules.tsv"
LOG_FILE="${CA_TEMP_DIR}/business_logs.tsv"
PARSED_FILE="${CA_TEMP_DIR}/parsed_content.txt"

# 규칙 데이터는 원본 문자열 그대로 조회하고, Windows 개행문자(\r)만 제거하여 안전하게 저장
RULE_QUERY="SELECT rule_id, target_ext, search_keyword, ref_type FROM terastream_parse_rules WHERE is_active = 'Y' AND ref_type != 'table' ORDER BY rule_id"
ca_db --batch --skip-column-names --raw -e "$RULE_QUERY" | tr -d '\r' > "$RULE_FILE" || exit 1

TARGET_EXTS="${TARGET_EXTENSIONS:-sh,ts,sql}"
IFS=',' read -r -a ext_array <<< "$TARGET_EXTS"
sql_in_clause=""
for ext in "${ext_array[@]}"; do
    ext="${ext//[[:space:]]/}"; [[ -n "$ext" ]] && sql_in_clause="${sql_in_clause:+$sql_in_clause,}'${ext,,}'"
done

LAST_ID=0
if [[ -f "$CA_STATE_FILE" ]]; then
    LAST_ID=$(cat "$CA_STATE_FILE")
    ca_info "이전 상태 발견: log_id > ${LAST_ID} 부터 이어서(Resume) 파싱합니다."
    printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
else
    ca_info "새로운 작업을 시작합니다."
    printf 'START TRANSACTION;\nDELETE D FROM rsync_terastream_deps D JOIN rsync_terastream_logs L ON L.id = D.log_id WHERE L.biz_se_cd = %s;\n' "$BIZ_SQL" > "$CA_SQL_FILE"
fi

declare -a RULE_IDS=() RULE_EXTENSIONS=() RULE_KEYWORDS=() RULE_TYPES=()
while IFS=$'\t' read -r rule_id ext keyword type; do
    [[ -n "$rule_id" ]] || continue
    RULE_IDS+=("$rule_id")
    RULE_EXTENSIONS+=("$ext")
    RULE_KEYWORDS+=("$keyword")
    RULE_TYPES+=("$type")
done < "$RULE_FILE"

sql_escape() { local val="$1"; val="${val//\\/\\\\}"; val="${val//\'/\'\'}"; printf "'%s'" "$val"; }

ca_info "파싱 대상 데이터 통계를 조회합니다..."
STATS_QUERY="SELECT COUNT(id), IFNULL(MIN(id), 0), IFNULL(MAX(id), 0) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN (${sql_in_clause}) AND id > ${LAST_ID}"
STATS_RESULT=$(ca_db --batch --skip-column-names --raw -e "$STATS_QUERY" || echo "0 0 0")
read -r TOTAL_TARGETS MIN_TARGET_ID MAX_TARGET_ID <<< "$STATS_RESULT"

if (( TOTAL_TARGETS == 0 )); then 
    ca_info "파싱할 잔여 파일이 없습니다."
    rm -f "$CA_SQL_FILE" "${CA_STATE_FILE:-}"
    exit 0
fi

CHUNK_SIZE=100
TOTAL_CHUNKS=$(( (TOTAL_TARGETS + CHUNK_SIZE - 1) / CHUNK_SIZE ))

ca_info "============================================================"
ca_info "분석 대상 전체 건수: ${TOTAL_TARGETS}건 (MIN: ${MIN_TARGET_ID}, MAX: ${MAX_TARGET_ID})"
ca_info "분할 작업 설정: 총 ${TOTAL_CHUNKS}회차 (회당 ${CHUNK_SIZE}건 처리)"
ca_info "============================================================"

GLOBAL_PROCESSED=0
RESULT_COUNT=0
START_TIME=$(date +%s)
LAST_PROCESSED_ID=$LAST_ID
TOTAL_INSERT_CNT=0

for (( chunk_idx=1; chunk_idx<=TOTAL_CHUNKS; chunk_idx++ )); do
    ca_info "[전체 ${chunk_idx}/${TOTAL_CHUNKS} 회차] 데이터 조회를 시작합니다."
    
    LOG_QUERY="SELECT id, LOWER(file_ext), REPLACE(REPLACE(TO_BASE64(file_name), CHAR(10), ''), CHAR(13), ''), IF(file_content IS NULL, 'NULL', REPLACE(REPLACE(TO_BASE64(file_content), CHAR(10), ''), CHAR(13), '')) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN (${sql_in_clause}) AND id > ${LAST_PROCESSED_ID} ORDER BY id LIMIT ${CHUNK_SIZE}"
    
    ca_info "실행 쿼리: $LOG_QUERY"
    ca_db --batch --skip-column-names --raw -e "$LOG_QUERY" > "$LOG_FILE" || exit 1
    
    CHUNK_FILES=$(wc -l < "$LOG_FILE" | tr -d '[:space:]')
    if (( CHUNK_FILES == 0 )); then 
        ca_info "조회된 잔여 데이터가 없습니다. 루프를 종료합니다."
        break
    fi

    CHUNK_PROCESSED=0
    
    while IFS=$'\t' read -r log_id file_ext filename_b64 content_b64; do
        [[ -n "$log_id" ]] || continue
        LAST_PROCESSED_ID="$log_id"
        ((CHUNK_PROCESSED += 1))
        ((GLOBAL_PROCESSED += 1))

        if (( CHUNK_PROCESSED % 10 == 0 || CHUNK_PROCESSED == CHUNK_FILES )); then
            NOW=$(date +%s); ELAPSED=$((NOW - START_TIME)); (( ELAPSED == 0 )) && ELAPSED=1
            SPEED=$(( GLOBAL_PROCESSED / ELAPSED )); (( SPEED == 0 )) && SPEED=1
            REMAINING_FILES=$(( TOTAL_TARGETS - GLOBAL_PROCESSED ))
            ETA_SEC=$(( REMAINING_FILES / SPEED ))
            
            PERCENT_GLOBAL=$(( GLOBAL_PROCESSED * 100 / TOTAL_TARGETS ))
            PERCENT_CHUNK=$(( CHUNK_PROCESSED * 100 / CHUNK_FILES ))
            
            printf -v ELAPSED_STR '%02d:%02d:%02d' $((ELAPSED/3600)) $(( (ELAPSED%3600)/60 )) $((ELAPSED%60))
            printf -v ETA_STR '%02d:%02d:%02d' $((ETA_SEC/3600)) $(( (ETA_SEC%3600)/60 )) $((ETA_SEC%60))
            
            printf '\r[전체 %2d/%2d: %3d%%] [현재블록: %3d%%] (%4d/%4d) | 추출: %d건 | 속도: %d개/초 | 경과: %s | 잔여: %s' \
                "$chunk_idx" "$TOTAL_CHUNKS" "$PERCENT_GLOBAL" "$PERCENT_CHUNK" "$CHUNK_PROCESSED" "$CHUNK_FILES" "$RESULT_COUNT" "$SPEED" "$ELAPSED_STR" "$ETA_STR"
        fi

        if [[ "$content_b64" == "NULL" ]]; then echo "$log_id" > "$CA_STATE_FILE"; continue; fi
        printf '%s' "$content_b64" | base64 -d > "$PARSED_FILE" 2>/dev/null || continue
        
        applicable_keywords=""
        declare -A KEYWORD_TO_RULE=()
        for ((rule_index=0; rule_index<${#RULE_IDS[@]}; rule_index++)); do
            target_ext="${RULE_EXTENSIONS[rule_index]//[[:space:]]/}"
            case ",${target_ext,,}," in *,"${file_ext}",*) ;; *) continue ;; esac
            kw_raw="${RULE_KEYWORDS[rule_index]}"
            IFS='|' read -r -a kw_tokens <<< "$kw_raw"
            for kw in "${kw_tokens[@]}"; do
                kw="${kw#"${kw%%[![:space:]]*}"}"; kw="${kw%"${kw##*[![:space:]]}"}"
                [[ -n "$kw" ]] || continue
                KEYWORD_TO_RULE["${kw,,}"]="$rule_index"
                applicable_keywords="${applicable_keywords:+$applicable_keywords|}${kw}"
            done
        done

        [[ -z "$applicable_keywords" ]] && { echo "$log_id" > "$CA_STATE_FILE"; continue; }

        parsed_stream="$(awk -v kws="$applicable_keywords" '
        BEGIN { IGNORECASE = 1; n = split(kws, arr, "|"); escaped_kws = ""; for (i = 1; i <= n; i++) { kw = arr[i]; gsub(/[][\\.^$*+?(){}|]/, "\\\\&", kw); if (kw != "") escaped_kws = (escaped_kws == "" ? "" : escaped_kws "|") kw; } full_regex = "(" escaped_kws ")[ \t]*=[ \t]*(\"([^\"]*)\"|\x27([^\x27]*)\x27|([^ \t\r\n;]+))" }
        { line = $0; while (match(line, full_regex)) { val_str = substr(line, RSTART, RLENGTH); match(val_str, /^[ \t]*[^= \t]+/); matched_kw = substr(val_str, RSTART, RLENGTH); gsub(/^[ \t]+|[ \t]+$/, "", matched_kw); sub(/^([^=]+)[ \t]*=[ \t]*/, "", val_str); if (val_str ~ /^".*"$/ || val_str ~ /^\x27.*\x27$/) { val_str = substr(val_str, 2, length(val_str) - 2); } if (val_str != "") { print matched_kw "\t" val_str; } line = substr(line, RSTART + RLENGTH); } }' "$PARSED_FILE")"

        if [[ -z "$parsed_stream" ]]; then echo "$log_id" > "$CA_STATE_FILE"; continue; fi

        declare -A SEEN_TARGETS=()
        file_sql_buffer=""
        insert_cnt=0

        while IFS=$'\t' read -r matched_kw ref_target; do
            [[ -n "$ref_target" ]] || continue
            rule_idx="${KEYWORD_TO_RULE["${matched_kw,,}"]:-}"; [[ -n "$rule_idx" ]] || continue
            keyword="${RULE_KEYWORDS[rule_idx]}"
            ref_type="${RULE_TYPES[rule_idx]}"
            result_type="$ref_type"
            dedupe_key="${ref_target,,}"

            if [[ "$ref_type" == "ts_call" && "${keyword,,}" == "projectname" ]]; then
                ref_target="${ref_target//\\//}"; while [[ "$ref_target" == */ ]]; do ref_target="${ref_target%/}"; done
                ref_target="${ref_target##*/}"; [[ -z "$ref_target" ]] && continue; dedupe_key="${ref_target,,}"
            elif [[ "$ref_type" == "ts_call" && "$keyword" == ".cmd" ]]; then
                if [[ "$ref_target" =~ ([[:alnum:]_.-]+\.(ts|sh)) ]]; then ref_target="${BASH_REMATCH[1]}"; result_type="${BASH_REMATCH[2]}_call"; dedupe_key="${ref_target,,}"; else continue; fi
            fi

            (( ${#ref_target} > 200 )) && continue
            [[ -n "${SEEN_TARGETS["$dedupe_key"]+present}" ]] && continue
            SEEN_TARGETS["$dedupe_key"]=1

            if [[ "$result_type" == "ts_call" ]]; then
                match_key="TSP-${ref_target##*/}"
            else
                match_key="$ref_target"
            fi

            target_sql="$(sql_escape "$ref_target")"
            type_sql="$(sql_escape "$result_type")"
            match_key_sql="$(sql_escape "$match_key")"

            file_sql_buffer+="INSERT INTO rsync_terastream_deps (log_id, ref_target, ref_type, match_key, synced_at) "
            file_sql_buffer+="SELECT ${log_id}, ${target_sql}, ${type_sql}, ${match_key_sql}, NOW() FROM DUAL "
            file_sql_buffer+="WHERE NOT EXISTS (SELECT 1 FROM rsync_terastream_deps WHERE log_id = ${log_id} AND ref_target = ${target_sql} AND ref_type = ${type_sql});\n"
            
            ((insert_cnt += 1))
            ((RESULT_COUNT += 1))
            ((TOTAL_INSERT_CNT += 1))
            
            if (( insert_cnt >= 500 )); then 
                printf '%b' "$file_sql_buffer" >> "$CA_SQL_FILE"
                file_sql_buffer=""
                insert_cnt=0
            fi
        done <<< "$parsed_stream"
        
        unset SEEN_TARGETS
        if [[ -n "$file_sql_buffer" ]]; then 
            printf '%b' "$file_sql_buffer" >> "$CA_SQL_FILE"
        fi
        
        echo "$log_id" > "$CA_STATE_FILE"

        # 2000건 단위로 DB 반영 후 백업
        if (( TOTAL_INSERT_CNT >= 2000 )); then
            printf 'COMMIT;\n' >> "$CA_SQL_FILE"
            ca_execute_sql_file "$CA_SQL_FILE" "KEEP_STATE" || exit 1
            printf 'START TRANSACTION;\n' > "$CA_SQL_FILE"
            TOTAL_INSERT_CNT=0
        fi
    done < "$LOG_FILE"
    printf '\n'
done

# 잔여 자투리 데이터 최종 반영 및 상태 파일 정리
if (( TOTAL_INSERT_CNT > 0 )); then
    printf 'COMMIT;\n' >> "$CA_SQL_FILE"
    ca_execute_sql_file "$CA_SQL_FILE" "DELETE_STATE" || exit 1
else
    rm -f "$CA_SQL_FILE"; [[ -f "$CA_STATE_FILE" ]] && rm -f "$CA_STATE_FILE"
fi

ca_info "종속성 파싱 완료"
