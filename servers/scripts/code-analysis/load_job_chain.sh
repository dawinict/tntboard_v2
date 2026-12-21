#!/bin/sh
# =============================================================
# load_job_chain.sh
# 체인 목록(.dat) -> chain_step.csv 변환 -> batch_chain_step 적재 (전체 재적재)
#   (make_chain_csv.sh + load_chain_step.sh 를 하나로 합친 것)
#
# 입력 형식 : CHAIN-214 : a.sh -> b.sh -> c.sh
# CSV 형식  : CHAIN-214,1,a.sh
#             CHAIN-214,2,b.sh
#             CHAIN-214,3,c.sh
#
# 사용법 : sh load_job_chain.sh <입력.dat 경로> [출력.csv 경로]
#   - 입력 경로는 필수입니다.
#   - 출력 경로를 생략하면 입력 파일과 같은 폴더에 chain_step.csv 로 만듭니다.
#   - 변환 중 오류 행이 하나라도 있으면 DB 에는 손대지 않고 멈춥니다.
#
#   예) sh load_job_chain.sh /data/batch/jobChainList.dat
#
# 접속 정보 : 다른 code-analysis 스크립트와 같은 config/config.conf 를 읽습니다.
#   DB_HOST / DB_PORT / DB_USER / DB_PASS / DB_NAME
#   - config.conf 는 git 에 올리지 않습니다. (.gitignore) config.conf.example 을 복사해 만드세요.
#   - 다른 설정 파일을 쓰려면 CODE_ANALYSIS_CONFIG=<경로> 로 지정합니다.
#   - config.conf 가 없으면 환경변수를 쓰고, 그래도 DB_PASS 가 없으면 실행 시 비밀번호를 묻습니다.
#
# 사전 조건 : 서버 local_infile=ON, 클라이언트 --local-infile=1
# 주의      : batch_chain_step 을 TRUNCATE 한 뒤 적재합니다. (되돌릴 수 없음)
# =============================================================

CONF=${CODE_ANALYSIS_CONFIG:-$(dirname "$0")/config/config.conf}
if [ -f "$CONF" ]; then
  . "$CONF"
  echo "설정 파일 : $CONF"
fi

DB_HOST=${DB_HOST:-127.0.0.1}
DB_PORT=${DB_PORT:-3306}
DB_USER=${DB_USER:-}
DB_NAME=${DB_NAME:-}
DB_PASS=${DB_PASS:-}
if [ -z "$DB_USER" ] || [ -z "$DB_NAME" ]; then
  echo "DB_USER, DB_NAME 이 없습니다. $CONF 를 만들거나 환경변수로 지정하세요." >&2
  exit 1
fi

# ---------- 인자 확인 ----------
if [ $# -lt 1 ] || [ -z "$1" ]; then
  echo "사용법 : sh $0 <입력.dat 경로> [출력.csv 경로]" >&2
  exit 1
fi

IN=$1
if [ ! -f "$IN" ]; then
  echo "입력 파일 없음: $IN" >&2
  exit 1
fi

CSV=${2:-$(dirname "$IN")/chain_step.csv}
if [ ! -d "$(dirname "$CSV")" ]; then
  echo "출력 폴더 없음: $(dirname "$CSV")" >&2
  exit 1
fi

# ---------- mysql 클라이언트 찾기 (DB 작업 전에 먼저 확인) ----------
# PATH 우선, 없으면 MariaDB 클라이언트 설치 위치(Windows)
MYSQL_BIN=$(command -v mysql || command -v mariadb)
if [ -z "$MYSQL_BIN" ]; then
  for c in "$HOME/AppData/Local/Programs/mariadb-client/bin/mysql.exe" \
           "/c/Users/$USERNAME/AppData/Local/Programs/mariadb-client/bin/mysql.exe"; do
    [ -x "$c" ] && MYSQL_BIN=$c && break
  done
fi
if [ -z "$MYSQL_BIN" ]; then
  echo "mysql 클라이언트를 찾을 수 없습니다. 설치하거나 PATH에 추가하세요." >&2
  exit 1
fi

# =============================================================
# 1단계: .dat -> CSV 변환
# =============================================================
echo "==== 1단계: CSV 변환 ===="

awk -F'[ \t]*:[ \t]*' '
{
  gsub(/\r/, "")                                   # 윈도우 줄바꿈 제거
  if ($0 ~ /^[ \t]*$/) next                        # 빈 줄 건너뛰기
  if ($0 ~ /^[ \t]*#/) next                        # 주석 줄 건너뛰기
  if (NF < 2) { print "형식 오류 " NR "행: " $0 > "/dev/stderr"; err++; next }

  chain = $1; gsub(/[ \t]/, "", chain)
  if (seen[chain]++) { print "중복 체인 " NR "행: " chain > "/dev/stderr"; err++; next }
  if (length(chain) > 30) { print "체인ID 길이초과(30) " NR "행: " chain > "/dev/stderr"; err++ }

  n = split($2, jobs, /[ \t]*->[ \t]*/); k = 0
  for (i = 1; i <= n; i++) {
    gsub(/[ \t]/, "", jobs[i])
    if (jobs[i] == "") continue                    # 빈 잡은 순번 건너뛰지 않음
    if (length(jobs[i]) > 50) { print "JOB 길이초과(50) " NR "행: " jobs[i] > "/dev/stderr"; err++ }
    printf "%s,%d,%s\n", chain, ++k, jobs[i]       # 실행순서 1, 2, 3 ...
  }
}
END { exit (err > 0) ? 2 : 0 }' "$IN" > "$CSV"
RC=$?

CSV_CHAIN=$(cut -d, -f1 "$CSV" | sort -u | wc -l | tr -d ' ')
CSV_STEP=$(wc -l < "$CSV" | tr -d ' ')

echo "입력 파일 : $IN"
echo "출력 파일 : $CSV"
echo "체인 수   : $CSV_CHAIN"
echo "스텝 수   : $CSV_STEP"

if [ $RC -ne 0 ]; then
  echo "변환 오류가 있어 DB 적재를 하지 않습니다. 위 메시지를 확인하세요." >&2
  exit $RC
fi
if [ "$CSV_STEP" -eq 0 ]; then
  echo "변환 결과가 0건이라 DB 적재를 하지 않습니다. (테이블이 비워지는 것을 막기 위함)" >&2
  exit 2
fi

# =============================================================
# 2단계: CSV -> batch_chain_step 적재
# =============================================================
echo "==== 2단계: DB 적재 ===="

# Windows 용 mysql.exe 는 /c/... 경로를 모르므로 C:/... 로 바꿔서 넘김 (Git Bash)
CSV_FOR_DB=$CSV
command -v cygpath >/dev/null 2>&1 && CSV_FOR_DB=$(cygpath -m "$CSV")

# 비밀번호는 명령줄(-p비밀번호)에 넣지 않고 MYSQL_PWD 환경변수로 넘김 (프로세스 목록에 보이지 않게)
PASS_OPT=""
if [ -n "$DB_PASS" ]; then
  MYSQL_PWD=$DB_PASS
  export MYSQL_PWD
else
  PASS_OPT="-p"
fi

MYSQL="$MYSQL_BIN --local-infile=1 --default-character-set=utf8mb4 -h $DB_HOST -P $DB_PORT -u $DB_USER $PASS_OPT $DB_NAME"

echo "적재 대상 : $CSV (체인 $CSV_CHAIN / 스텝 $CSV_STEP)"
echo "대상 DB   : $DB_USER@$DB_HOST:$DB_PORT/$DB_NAME"

RESULT=$($MYSQL -N -B <<EOF
TRUNCATE TABLE batch_chain_step;

LOAD DATA LOCAL INFILE '$CSV_FOR_DB'
INTO TABLE batch_chain_step
CHARACTER SET utf8mb4
FIELDS TERMINATED BY ','
LINES TERMINATED BY '\n'
(chain_id, step_seq, job_id);

SHOW WARNINGS;

SELECT CONCAT('COUNT|', COUNT(DISTINCT chain_id), '|', COUNT(*))
FROM batch_chain_step;
EOF
)
RC=$?

if [ $RC -ne 0 ]; then
  echo "적재 실패 (mysql 종료코드 $RC)" >&2
  exit $RC
fi

WARN=$(echo "$RESULT" | grep -v '^COUNT|')
COUNT_LINE=$(echo "$RESULT" | grep '^COUNT|')
DB_CHAIN=$(echo "$COUNT_LINE" | cut -d'|' -f2)
DB_STEP=$(echo "$COUNT_LINE" | cut -d'|' -f3)

if [ -n "$WARN" ]; then
  echo "---- 경고 ----"
  echo "$WARN"
  echo "--------------"
fi

echo "DB 적재   : 체인 $DB_CHAIN / 스텝 $DB_STEP"

if [ "$CSV_CHAIN" = "$DB_CHAIN" ] && [ "$CSV_STEP" = "$DB_STEP" ] && [ -z "$WARN" ]; then
  echo "결과      : 정상 (CSV와 건수 일치)"
  exit 0
else
  echo "결과      : 불일치 또는 경고 발생 - 확인 필요" >&2
  exit 3
fi
