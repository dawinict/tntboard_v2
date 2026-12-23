// =============================================================
// envCode.js — 환경변수 코드(env_code) 관리 API
//   GET    /envcode        목록 (조건·정렬·페이징)
//   GET    /envcode/envs   환경변수 선택 목록
//   POST   /envcode/save   등록(id 없음) / 수정(id 있음)
//   DELETE /envcode        여러 건 삭제 { ids: [...] }
// =============================================================
import { Router } from 'express';
import envCode from '../model/tenvCode.js';

const router = Router();

const PAGE_SIZES = [10, 30, 50, 100, 300, 500];   // 화면의 "페이지당" 선택값과 같아야 함
const SORT_KEYS = ['id', 'env', 'code', 'biz', 'path'];
const MAX_PAGE = 100000;

function badRequest(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

function optionalText(value, label, maxLength = 100) {
    if (value === undefined) return '';
    if (typeof value !== 'string') throw badRequest(`${label} 값이 올바르지 않습니다.`);
    const text = value.trim();
    if (text.length > maxLength) throw badRequest(`${label}은(는) ${maxLength}자 이하로 입력해 주세요.`);
    return text;
}

function handleError(res, error, fallback) {
    console.error(fallback, error);
    res.status(error.status || 500).json({
        message: error.status ? error.message : fallback,
        ...(error.errors ? { errors: error.errors } : {}),   // 항목별 오류 (등록/수정 검증)
    });
}

router.get('/', async (req, res) => {
    try {
        const code = optionalText(req.query.code, '원본코드/경로');
        const bizSeCd = optionalText(req.query.bizSeCd, '업무코드', 50);
        const env = optionalText(req.query.envCode, '환경변수', 50);

        const sort = req.query.sort === undefined ? 'id' : req.query.sort;
        if (!SORT_KEYS.includes(sort)) throw badRequest('정렬 기준이 올바르지 않습니다.');
        const dir = req.query.dir === undefined ? 'desc' : req.query.dir;
        if (!['asc', 'desc'].includes(dir)) throw badRequest('정렬 방향이 올바르지 않습니다.');

        const size = req.query.size === undefined ? 10 : Number(req.query.size);
        if (!PAGE_SIZES.includes(size)) throw badRequest(`페이지당 건수는 ${PAGE_SIZES.join(', ')} 중에서 선택해 주세요.`);
        const page = req.query.page === undefined ? 1 : Number(req.query.page);
        if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) throw badRequest('페이지 번호가 올바르지 않습니다.');

        res.json(await envCode.findPage({ code, bizSeCd, envCode: env, sort, dir, page, size }));
    } catch (error) {
        handleError(res, error, '환경변수 코드를 조회하지 못했습니다.');
    }
});

router.get('/envs', async (req, res) => {
    try {
        res.json(await envCode.envList());
    } catch (error) {
        handleError(res, error, '환경변수 목록을 조회하지 못했습니다.');
    }
});

router.post('/save', async (req, res) => {
    try {
        const id = await envCode.save(req.body);
        res.json({ rdata: 1, id });
    } catch (error) {
        handleError(res, error, '환경변수 코드를 저장하지 못했습니다.');
    }
});

router.delete('/', async (req, res) => {
    try {
        const deleted = await envCode.removeMany(req.body);
        res.json({ rdata: 1, deleted });
    } catch (error) {
        handleError(res, error, '환경변수 코드를 삭제하지 못했습니다.');
    }
});

export default router;
