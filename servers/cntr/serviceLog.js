// =============================================================
// serviceLog.js — 서비스 요청 로그 조회 API
//   GET /servicelog?from=2026-12-29&to=2026-12-29&user=&keyword=&result=&page=1&until=
//     result: 빈 값(전체) · ok(성공) · fail(실패) · slow(느린 요청)
//     until: 첫 페이지의 답에 있던 값. 다음 페이지를 볼 때 그대로 보냄
//   기록은 ../middle/requestLog.js 가 자동으로 남깁니다.
// =============================================================
import { Router } from 'express';
import tserviceLog from '../model/tserviceLog.js';
import { timeText } from '../model/serviceLogRules.js';

const router = Router();
const RESULTS = ['', 'ok', 'fail', 'slow'];
const MAX_TEXT = 100;   // 검색어의 최대 길이

function badRequest(message) {
    return Object.assign(new Error(message), { status: 400 });
}

const readText = (value) => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

function readDay(value) {
    const day = readText(value) || timeText(new Date()).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw badRequest('날짜는 2026-12-29 처럼 입력해 주세요.');
    return day;
}

function readConditions(query) {
    const from = readDay(query.from);
    const to = readDay(query.to);
    if (from > to) throw badRequest('시작일이 종료일보다 늦습니다.');
    const result = readText(query.result);
    if (!RESULTS.includes(result)) throw badRequest('결과 값이 올바르지 않습니다.');
    const page = Math.max(1, Math.trunc(Number(readText(query.page))) || 1);
    return { from, to, result, page, until: readText(query.until), user: readText(query.user), keyword: readText(query.keyword) };
}

router.get('/', async (req, res) => {
    try {
        res.json(await tserviceLog.search(readConditions(req.query)));
    } catch (error) {
        if (!error.status) console.error('서비스 로그 조회 오류:', error);
        res.status(error.status || 500).json({ message: error.status ? error.message : '서비스 로그를 조회하지 못했습니다.' });
    }
});

export default router;
