#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
source "${SCRIPT_DIR}/common.sh"

usage() {
    cat <<'USAGE'
사용법:
  extract_sql_tables.sh [-d] <biz_se_cd>
옵션:
  -d    디버그 모드. 종료 후 임시 및 상태 파일을 삭제하지 않음.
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
ca_info "미등록 테이블(SQL 문맥 기반) 전수 추출 시작: script=${0##*/}, pid=$$ (디버그: ${CA_DEBUG})"

BIZ_SE_CD="$1"
ca_find_db_client
ca_prepare_temp
trap ca_cleanup EXIT
ca_prepare_database

BIZ_SQL="$(ca_sql_text "$BIZ_SE_CD")"
LOG_DIR="${CODE_ANALYSIS_LOG_DIR:-${CA_SCRIPT_DIR}/logs}"
mkdir -p "$LOG_DIR"

CA_STATE_FILE="${LOG_DIR%/}/state_${BIZ_SE_CD}_${0##*/}.state"
OUT_DETAIL="${LOG_DIR%/}/unregistered_tables_${BIZ_SE_CD}_detail.tsv"
OUT_UNREG_SUMMARY="${LOG_DIR%/}/unregistered_tables_${BIZ_SE_CD}_summary.txt"

LOG_FILE="${CA_TEMP_DIR}/business_logs.tsv"
PARSED_FILE="${CA_TEMP_DIR}/parsed_content.txt"

TABLE_EXTS="${TABLE_TARGET_EXTENSIONS:-ts,sql,c,pc}"
MASTER_FILE="${CA_SCRIPT_DIR}/${TABLE_MASTER_FILE:-config/table_master.dat}"

IFS=',' read -r -a ext_array <<< "$TABLE_EXTS"
sql_in_clause=""
for ext in "${ext_array[@]}"; do
    ext="${ext//[[:space:]]/}"
    [[ -n "$ext" ]] && sql_in_clause="${sql_in_clause:+$sql_in_clause,}'${ext,,}'"
done

LAST_ID=0
if [[ -f "$CA_STATE_FILE" ]]; then
    LAST_ID=$(cat "$CA_STATE_FILE")
    ca_info "이전 상태 발견: log_id > ${LAST_ID} 부터 이어서(Resume) 추출합니다."
else
    ca_info "새로운 미등록 테이블 전수 추출 작업을 시작합니다."
    printf "LOG_ID\tFILE_EXT\tFILE_NAME\tSQL_CONTEXT\tUNREGISTERED_TABLE\n" > "$OUT_DETAIL"
fi

ca_info "추출 대상 데이터 통계를 조회합니다..."
STATS_QUERY="SELECT COUNT(id), IFNULL(MIN(id), 0), IFNULL(MAX(id), 0) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN (${sql_in_clause}) AND id > ${LAST_ID}"
STATS_RESULT=$(ca_db --batch --skip-column-names --raw -e "$STATS_QUERY" || echo "0 0 0")
read -r TOTAL_TARGETS MIN_TARGET_ID MAX_TARGET_ID <<< "$STATS_RESULT"

if (( TOTAL_TARGETS == 0 )); then 
    ca_info "추출할 잔여 파일이 없습니다."
    rm -f "${CA_STATE_FILE:-}"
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

for (( chunk_idx=1; chunk_idx<=TOTAL_CHUNKS; chunk_idx++ )); do
    LOG_QUERY="SELECT id, LOWER(file_ext), REPLACE(REPLACE(TO_BASE64(file_name), CHAR(10), ''), CHAR(13), ''), IF(file_content IS NULL, 'NULL', REPLACE(REPLACE(TO_BASE64(file_content), CHAR(10), ''), CHAR(13), '')) FROM rsync_terastream_logs WHERE biz_se_cd = ${BIZ_SQL} AND LOWER(file_ext) IN (${sql_in_clause}) AND id > ${LAST_PROCESSED_ID} ORDER BY id LIMIT ${CHUNK_SIZE}"
    
    ca_db --batch --skip-column-names --raw -e "$LOG_QUERY" > "$LOG_FILE" || exit 1
    
    CHUNK_FILES=$(wc -l < "$LOG_FILE" | tr -d '[:space:]')
    if (( CHUNK_FILES == 0 )); then 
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
            
            printf '\r[전체 %2d/%2d: %3d%%] [현재블록: %3d%%] (%4d/%4d) | 미등록추출: %d건 | 속도: %d개/초 | 경과: %s | 잔여: %s' \
                "$chunk_idx" "$TOTAL_CHUNKS" "$PERCENT_GLOBAL" "$PERCENT_CHUNK" "$CHUNK_PROCESSED" "$CHUNK_FILES" "$RESULT_COUNT" "$SPEED" "$ELAPSED_STR" "$ETA_STR"
        fi

        if [[ "$content_b64" == "NULL" ]]; then echo "$log_id" > "$CA_STATE_FILE"; continue; fi
        printf '%s' "$content_b64" | base64 -d > "$PARSED_FILE" 2>/dev/null || continue
        fname=$(printf '%s' "$filename_b64" | base64 -d 2>/dev/null || echo "UNKNOWN")

        # SQL 문맥 기반 테이블 추출 후 master 목록에 없는 것만 필터링 출력
        unreg_rows="$(awk -v lid="$log_id" -v ext="$file_ext" -v fn="$fname" '
        BEGIN {
            IGNORECASE = 1
            in_cmt = 0
            split("DUAL SELECT WHERE SET VALUES INTO FROM TABLE SUBSTR TRIM NVL NVL2 DECODE CASE WHEN THEN ELSE END AND OR NOT IN IS NULL EXISTS JOIN LEFT RIGHT INNER OUTER FULL CROSS ON GROUP ORDER BY HAVING UNION ALL DISTINCT TOP ROWNUM SYSDATE CURRENT_DATE CHAR VARCHAR VARCHAR2 INT INTEGER NUMBER FLOAT DATE TIMESTAMP", stop_arr)
            for (i in stop_arr) stopwords[stop_arr[i]] = 1
        }
        FNR == NR {
            gsub(/^[ \t\r]+|[ \t\r]+$/, "", $0)
            if ($0 != "") master[toupper($0)] = 1
            next
        }
        {
            line = $0
            sub(/\r$/, "", line)

            if (in_cmt) {
                if (match(line, /\*\//)) { line = substr(line, RSTART + RLENGTH); in_cmt = 0 }
                else next
            }
            while (match(line, /\/\*/)) {
                p = substr(line, 1, RSTART - 1)
                r = substr(line, RSTART + 2)
                if (match(r, /\*\//)) line = p " " substr(r, RSTART + RLENGTH)
                else { line = p; in_cmt = 1; break }
            }
            sub(/--.*/, "", line)
            sub(/\/\/.*/, "", line)

            gsub(/\\n|\\t|\\r|"/, " ", line)
            gsub(/[ \t]+/, " ", line)
            if (line ~ /^ *$/) next
            full_text = full_text " " line
        }
        END {
            pat = "(^|[^A-Za-z0-9_])(FROM|JOIN|INSERT[ ]+INTO|UPDATE|DELETE[ ]+FROM|DELETE|TRUNCATE[ ]+TABLE|MERGE[ ]+INTO)[ ]+([A-Za-z0-9_$#]+(\\.[A-Za-z0-9_$#]+)?)"
            
            str = full_text
            while (match(str, pat)) {
                matched = substr(str, RSTART, RLENGTH)
                str = substr(str, RSTART + RLENGTH)

                sub(/^[^A-Za-z0-9_]+/, "", matched)
                n = split(matched, parts, /[ ]+/)
                raw_tbl = toupper(parts[n])
                ctx = toupper(parts[1])

                if (str ~ /^[ ]*\(/) continue
                if (raw_tbl ~ /^[0-9]+$/) continue
                if (raw_tbl in stopwords) continue

                pure_tbl = raw_tbl
                sub(/^.*\./, "", pure_tbl)
                if (pure_tbl in stopwords) continue

                # 마스터에 등록된 테이블은 제외 (미등록 테이블만 추출)
                if ((raw_tbl in master) || (pure_tbl in master)) continue

                key = ctx "|" raw_tbl
                if (!(key in seen)) {
                    seen[key] = 1
                    printf "%s\t%s\t%s\t%s\t%s\n", lid, ext, fn, ctx, raw_tbl
                }
            }
        }' "$MASTER_FILE" "$PARSED_FILE")"

        if [[ -n "$unreg_rows" ]]; then
            printf '%s\n' "$unreg_rows" >> "$OUT_DETAIL"
            matched_cnt=$(printf '%s\n' "$unreg_rows" | wc -l | tr -d '[:space:]')
            ((RESULT_COUNT += matched_cnt))
        fi

        echo "$log_id" > "$CA_STATE_FILE"
    done < "$LOG_FILE"
    printf '\n'
done

if (( CA_DEBUG == 0 )); then
    rm -f "$CA_STATE_FILE"
fi

# 미등록 테이블 중복 제거 및 빈도수 순 요약 생성
tail -n +2 "$OUT_DETAIL" | cut -f5 | sort | uniq -c | sort -rn > "$OUT_UNREG_SUMMARY"
UNREG_UNIQUE_CNT=$(wc -l < "$OUT_UNREG_SUMMARY" | tr -d '[:space:]')

ca_info "============================================================"
ca_info "미등록 테이블 전수 추출 완료 (총 ${RESULT_COUNT}건 / 고유 테이블 ${UNREG_UNIQUE_CNT}종)"
ca_info " - 상세 매핑 파일: $OUT_DETAIL"
ca_info " - 요약 목록 파일: $OUT_UNREG_SUMMARY"
ca_info "============================================================"
