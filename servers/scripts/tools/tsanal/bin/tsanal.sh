#!/bin/bash

# 환경 설정 및 변수 로드
BASE_DIR=$(dirname "$0")/..
source "${BASE_DIR}/config/tsanal.conf"

CONSOLE_ONLY="N"
if [ "$1" == "-c" ]; then
    CONSOLE_ONLY="Y"
    TARGET_DIR="$2"
else
    TARGET_DIR="$1"
fi

TARGET_DIR=${TARGET_DIR:-"./"}

# [핵심] Config에서 outputFileExtnd 읽어오기 (없으면 csv로 폴백)
OUT_EXT=${outputFileExtnd:-"csv"}

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
# 결과 파일은 Config 확장자(.dat) 적용, 로그 파일은 .log 고정
RESULT_FILE="${BASE_DIR}/logs/tsanal_result_${TIMESTAMP}.${OUT_EXT}"
EXEC_LOG="${BASE_DIR}/logs/tsanal_execution_${TIMESTAMP}.log"

mkdir -p "${BASE_DIR}/logs"

exec > >(tee -a "$EXEC_LOG") 2>&1

echo "[INFO] Target Directory: $TARGET_DIR"
echo "[INFO] Deep Scan Option: ${DEEP_SCAN_SQL_IF_MISSING:-Y}"
echo "[INFO] Output Extension: .${OUT_EXT}"

FILES=$(find "$TARGET_DIR" -type f -name "*.ts")
FILE_COUNT=$(echo "$FILES" | grep -c . || true)

if [ "$FILE_COUNT" -eq 0 ]; then
    echo "[INFO] No .ts files found in $TARGET_DIR."
    exit 0
fi

echo "[INFO] Found $FILE_COUNT (.ts) file(s). Processing analysis..."
echo "--------------------------------------------------------------------------------"

HEADER="FILE_NAME,PGM_NAME,PGM_DESC,DOMAIN,CYCLE,TABLES"
echo "$HEADER" | tee "$RESULT_FILE"

for f in $FILES; do
    awk -v file="$f" \
        -v delim="${CSV_DELIMITER:-","}" \
        -v reg_name="$(printf "$REG_PATTERN_TEMPLATE" "$META_KW_PGM_NAME")" \
        -v reg_desc="$(printf "$REG_PATTERN_TEMPLATE" "$META_KW_PGM_DESC")" \
        -v reg_dom="$(printf "$REG_PATTERN_TEMPLATE" "$META_KW_DOMAIN")" \
        -v reg_cyc="$(printf "$REG_PATTERN_TEMPLATE" "$META_KW_CYCLE")" \
        -v tbl_prefix="${TABLE_PREFIX_PATTERN}" \
        -v tbl_ex="${TABLE_EXCLUDE_PATTERN}" \
        -v deep_scan="${DEEP_SCAN_SQL_IF_MISSING:-Y}" \
        -v fdir="$(dirname "$f")" \
        -f "${BASE_DIR}/bin/tsanal.awk" "$f" | tee -a "$RESULT_FILE"
done

echo "--------------------------------------------------------------------------------"
echo "[OK] Analysis Completed: $FILE_COUNT files processed."
echo "[INFO] Result file saved to: $RESULT_FILE"
echo "[INFO] Execution log saved to: $EXEC_LOG"
