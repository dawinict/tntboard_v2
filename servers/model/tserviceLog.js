// =============================================================
// tserviceLog.js — 서비스 요청 로그 조회
//   최근 로그가 파일 끝에 있으므로, 파일을 뒤에서부터 조금씩 읽습니다.
//   SEARCH_TIME 이 지나면 멈추고, 그때까지 찾은 건수를 '이상'으로 알려줍니다.
// =============================================================
import fs from 'node:fs';
import { listLogFiles, writeWaiting } from './serviceLogFile.js';
import { PAGE_SIZE, RESULT, SEARCH_TIME, SLOW_MS } from './serviceLogRules.js';

const READ_SIZE = 256 * 1024;   // 한 번에 읽는 크기
const NEW_LINE = 10;            // 줄바꿈 글자의 번호

/** 파일을 뒤에서부터 읽어 줄 묶음을 돌려줌 (묶음 안에서도 최근 줄이 먼저) */
async function* readBackward(file) {
    const handle = await fs.promises.open(file, 'r');
    try {
        let position = (await handle.stat()).size;
        let rest = Buffer.alloc(0);   // 앞부분이 아직 안 읽힌 줄
        while (position > 0) {
            const size = Math.min(READ_SIZE, position);
            position -= size;
            const { buffer } = await handle.read(Buffer.alloc(size), 0, size, position);
            const block = Buffer.concat([buffer, rest]);
            const cut = position === 0 ? 0 : block.indexOf(NEW_LINE) + 1;
            rest = cut === 0 && position > 0 ? block : block.subarray(0, cut);
            if (cut > 0 || position === 0) yield block.subarray(cut).toString('utf8').split('\n').reverse();
        }
    } finally {
        await handle.close();
    }
}

function readLine(line) {
    try {
        return line ? JSON.parse(line) : null;
    } catch {
        return null;   // 서버가 갑자기 꺼져 반만 써진 줄은 건너뜀
    }
}

const isSlow = (row) => row.ms > SLOW_MS && !row.stream;
const RESULT_CHECKS = {
    ok: (row) => row.result === RESULT.OK,
    fail: (row) => row.result === RESULT.FAIL || row.result === RESULT.DOWN,
    slow: isSlow,
};

/** 조건에 맞는지 확인하는 함수를 만듦 */
function makeFilter({ user, keyword, result, until }) {
    const userText = user.toLowerCase();
    const keywordText = keyword.toLowerCase();
    const isResult = RESULT_CHECKS[result] ?? (() => true);
    return (row) => {
        if (until && row.at > until) return false;
        if (!isResult(row)) return false;
        if (userText && !row.user.toLowerCase().includes(userText)) return false;
        const words = `${row.screen} ${row.service} ${row.path} ${row.params} ${row.reason} ${row.ip}`;
        return !keywordText || words.toLowerCase().includes(keywordText);
    };
}

/** 파일 1개에서 조건에 맞는 줄을 rows 에 담음. 시간이 지나 멈췄으면 true. 단, 보여줄 만큼(needed)은 찾고 멈춤 */
async function searchFile(file, matches, rows, { needed, endTick }) {
    for await (const lines of readBackward(file)) {
        const found = lines.map(readLine).filter((row) => row && matches(row));
        rows.push(...found);
        if (rows.length >= needed && performance.now() > endTick) return true;
    }
    return false;
}

/**
 * until: 이 시각까지의 로그만 봄. 페이지를 넘기는 동안 새 로그가 쌓여 줄이 밀리는 것을 막음
 * @returns {{ rows, page, size, total, isCut, until, slowMs }} isCut: 조건에 맞는 로그가 total 보다 더 있을 수 있음
 */
async function search({ from, to, page = 1, ...conditions }) {
    await writeWaiting();   // 방금 들어온 요청도 보이게 함
    const limit = { needed: page * PAGE_SIZE, endTick: performance.now() + SEARCH_TIME };
    const files = (await listLogFiles()).filter(({ day }) => day >= from && day <= to);
    const matches = makeFilter(conditions);
    const rows = [];
    let isCut = false;
    for (const { file } of files) {
        isCut = await searchFile(file, matches, rows, limit);
        if (isCut) break;
    }
    rows.sort((a, b) => (a.at < b.at ? 1 : -1));   // 파일에는 끝난 순서로 있으므로 시작 시각으로 다시 정렬
    const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const until = conditions.until || (rows[0]?.at ?? '');
    return { rows: pageRows, page, size: PAGE_SIZE, total: rows.length, isCut, until, slowMs: SLOW_MS };
}

export default { search };
