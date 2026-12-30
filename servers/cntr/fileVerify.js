// =============================================================
// fileVerify.js — 파일검증 조회 API
//   GET /fileverify?from=2026-12-01&to=2026-12-28&trnsSe=&dept=&bizCode=&fileName=&result=&page=1
//     빈 값은 '전체'. result: OK(정상) · DIFF(불일치) · NO_TOBE(TO-BE 값 없음) · NO_ASIS(AS-IS 값 없음)
// =============================================================
import { Router } from 'express';
import tfileVerify from '../model/tfileVerify.js';
import { RESULTS } from '../model/fileVerifyRules.js';

const router = Router();
const MAX_TEXT = 100;   // 조건 1개의 최대 길이

function badRequest(message) {
    return Object.assign(new Error(message), { status: 400 });
}

const readText = (value) => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

/** 2026-12-28 → 20261228 (DB 에 저장된 모양) */
function readDay(value) {
    const day = readText(value);
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw badRequest('날짜는 2026-12-28 처럼 입력해 주세요.');
    return day.replaceAll('-', '');
}

function readConditions(query) {
    const from = readDay(query.from);
    const to = readDay(query.to);
    if (from && to && from > to) throw badRequest('시작일이 종료일보다 늦습니다. 날짜를 바꿔 주세요.');
    const result = readText(query.result);
    if (result && !RESULTS.includes(result)) throw badRequest('결과 값이 올바르지 않습니다. 결과를 다시 골라 주세요.');
    const page = Math.min(1000000, Math.max(1, Math.trunc(Number(readText(query.page))) || 1));
    return {
        from, to, result, page,
        trnsSe: readText(query.trnsSe), dept: readText(query.dept),
        bizCode: readText(query.bizCode), fileName: readText(query.fileName),
    };
}

router.get('/', async (req, res) => {
    try {
        res.json(await tfileVerify.search(readConditions(req.query)));
    } catch (error) {
        if (!error.status) console.error('파일검증 조회 오류:', error);
        const message = error.status ? error.message : '파일검증 결과를 조회하지 못했습니다. DB 연결과 서버 로그를 확인해 주세요.';
        res.status(error.status || 500).json({ message });
    }
});

export default router;
