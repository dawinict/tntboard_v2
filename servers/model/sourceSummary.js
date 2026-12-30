// 소스 통계 화면에 보낼 결과를 만듭니다.
//   소스가 수백만 건이면 세는 데 10초가 넘어서, 센 결과를 서버 메모리에 보관했다가 다시 씁니다.
//   1. 소스가 그대로면      → 보관한 결과를 바로 보냄
//   2. 소스가 바뀌었으면    → 새로 셈. WAIT_MS 안에 안 끝나면 이전 결과를 먼저 보냄 (isOld = true)
//   3. 보관한 결과가 없으면 → 다 셀 때까지 기다림 (서버를 켠 직후뿐)

// ===== 설정 =====
const WAIT_MS = 600; // 새로 세는 것을 기다려 주는 시간 (1000 = 1초)

const toKey = (value) => String(value ?? '').trimEnd().toUpperCase(); // DB 처럼 대소문자를 구분하지 않으려고
const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

/** 조회 결과를 { 이름: 건수 } 모양으로 바꿉니다. */
function toCountMap(rows, makeKey) {
    const countMap = {};
    for (const row of rows) {
        const key = makeKey(row);
        countMap[key] = (countMap[key] ?? 0) + Number(row.row_count);
    }
    return countMap;
}

function makeScreenRow(code, batchCounts, savedCounts) {
    const codeKey = toKey(code.biz_se_cd);
    const countOf = (fileExt) => savedCounts.sourceCounts[`${codeKey}/${fileExt}`] ?? 0;
    const fileCountOf = (refType) => savedCounts.fileCounts[`${codeKey}/${refType}`] ?? 0;
    return {
        ...code,
        sh_count: countOf('SH'),
        ts_count: countOf('TS'),
        cp_count: countOf('CP'),
        sqc_count: countOf('SQC'),
        jas_count: batchCounts[codeKey] ?? 0,
        in_file_count: fileCountOf('IN_FILE'),
        out_file_count: fileCountOf('OUT_FILE')
    };
}

/** queries: 조회문 모음 (실제는 tsourceSummary.js, 시험할 때는 가짜 조회) */
export function createSourceSummary(queries) {
    let savedCounts = null; // 마지막으로 센 결과
    let runningCount = null; // 지금 세고 있는 작업 (여러 명이 열어도 한 번만 세려고)

    async function countSources(businessCodes, changeMark) {
        const sourceRows = await queries.findSourceCounts(businessCodes);
        const fileRows = await queries.findFileCounts(businessCodes);
        savedCounts = {
            changeMark,
            countedAt: new Date().toISOString(),
            sourceCounts: toCountMap(sourceRows, (row) => `${toKey(row.biz_se_cd)}/${toKey(row.file_ext)}`),
            fileCounts: toCountMap(fileRows, (row) => `${toKey(row.biz_se_cd)}/${toKey(row.ref_type)}`)
        };
        return savedCounts;
    }

    function startCounting(businessCodes, changeMark) {
        if (runningCount) return runningCount;
        runningCount = countSources(businessCodes, changeMark)
            .catch((error) => {
                console.error('소스 통계를 세지 못했습니다. DB 연결과 조회 시간 제한을 확인하세요:', error);
                throw error;
            })
            .finally(() => { runningCount = null; });
        return runningCount;
    }

    async function findCounts(businessCodes, changeMark) {
        if (savedCounts?.changeMark === changeMark) return savedCounts;
        const newCounts = startCounting(businessCodes, changeMark);
        if (!savedCounts) return newCounts;
        const oldCounts = savedCounts;
        return Promise.race([newCounts, wait(WAIT_MS).then(() => oldCounts)]);
    }

    return async function findSourceSummary() {
        const codes = await queries.findBusinessCodes();
        if (!codes.length) return { rows: [], countedAt: null, isOld: false };

        const businessCodes = codes.map((code) => code.biz_se_cd);
        const batchCounts = toCountMap(await queries.findBatchCounts(), (row) => toKey(row.biz_se_cd));
        // 업무코드가 추가되거나 빠져도 새로 세도록 업무코드 목록도 같이 비교함
        const changeMark = `${await queries.findChangeMark()} ${[...businessCodes].sort().join(',')}`;
        const counts = await findCounts(businessCodes, changeMark);
        return {
            rows: codes.map((code) => makeScreenRow(code, batchCounts, counts)),
            countedAt: counts.countedAt,
            isOld: counts.changeMark !== changeMark
        };
    };
}
