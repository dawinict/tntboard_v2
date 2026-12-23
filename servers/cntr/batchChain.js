// =============================================================
// batchChain.js — 배치 체인 실행순서 조회 API
//   GET /batchchain          목록 (조건·정렬·페이징)
//   GET /batchchain/related  스크립트 1개의 연관정보 (rsync_terastream_logs/deps 조회, tbatchChainRelated.js 참고)
// =============================================================
import { Router } from 'express';
import batchChain from '../model/tbatchChain.js';
import batchChainRelated from '../model/tbatchChainRelated.js';

const router = Router();

const PAGE_SIZES = [10, 30, 50, 100, 300, 500];   // 화면의 "페이지당" 선택값과 같아야 함
const SORT_KEYS = ['chain', 'cnt', 'upd'];
const MAX_PAGE = 100000;

function badRequest(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

// 문자열 조건: 없으면 '', 있으면 앞뒤 공백 제거 후 길이 제한
function optionalText(value, label, maxLength = 50) {
    if (value === undefined) return '';
    if (typeof value !== 'string') throw badRequest(`${label} 값이 올바르지 않습니다.`);
    const text = value.trim();
    if (text.length > maxLength) throw badRequest(`${label}은(는) ${maxLength}자 이하로 입력해 주세요.`);
    return text;
}

function handleError(res, error, fallback, context) {
    console.error(context, error);
    res.status(error.status || 500).json({
        message: error.status ? error.message : fallback,
    });
}

router.get('/', async (req, res) => {
    try {
        const chainId = optionalText(req.query.chainId, '체인ID');
        const jobId = optionalText(req.query.jobId, '스크립트명');

        const useYn = req.query.useYn === undefined ? 'Y' : req.query.useYn;   // '' = 전체
        if (!['Y', 'N', ''].includes(useYn)) throw badRequest('사용여부 값이 올바르지 않습니다.');

        const sort = req.query.sort === undefined ? 'upd' : req.query.sort;
        if (!SORT_KEYS.includes(sort)) throw badRequest('정렬 기준이 올바르지 않습니다.');
        const dir = req.query.dir === undefined ? 'desc' : req.query.dir;
        if (!['asc', 'desc'].includes(dir)) throw badRequest('정렬 방향이 올바르지 않습니다.');

        const size = req.query.size === undefined ? 10 : Number(req.query.size);
        if (!PAGE_SIZES.includes(size)) throw badRequest(`페이지당 건수는 ${PAGE_SIZES.join(', ')} 중에서 선택해 주세요.`);
        const page = req.query.page === undefined ? 1 : Number(req.query.page);
        if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) throw badRequest('페이지 번호가 올바르지 않습니다.');

        res.json(await batchChain.findPage({ chainId, jobId, useYn, sort, dir, page, size }));
    } catch (error) {
        handleError(res, error, '배치 체인 목록 조회에 실패했습니다.', '배치 체인 목록 조회 오류:');
    }
});

router.get('/related', async (req, res) => {
    try {
        const jobId = optionalText(req.query.jobId, '스크립트명');
        if (!jobId) throw badRequest('스크립트명을 입력해 주세요.');
        const chainId = optionalText(req.query.chainId, '체인ID');
        res.json(await batchChainRelated.findRelatedInfo({ chainId, jobId }));
    } catch (error) {
        handleError(res, error, '연관정보 조회에 실패했습니다.', '배치 체인 연관정보 조회 오류:');
    }
});

export default router;
