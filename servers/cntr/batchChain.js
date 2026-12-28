// =============================================================
// batchChain.js — 배치 체인 실행순서 조회 API
//   GET /batchchain          목록 (조건·정렬·페이징, tbatchChain.js 참고)
//   GET /batchchain/flow     체인별 파일 흐름 (조건·정렬·페이징, 스텝마다 스크립트 / IN / OUT, tbatchChainFlow.js 참고)
//   GET /batchchain/scripts    작업 목록 (부서·업무코드·작업명·작업내용 조건, 배치 선후행 화면, tbatchChainNeighbor.js 참고)
//   GET /batchchain/neighbors  작업 1개의 선행·후행 작업 (배치 선후행, tbatchChainNeighbor.js 참고)
//   POST /batchchain/jobflow/upload  CSV 형식의 .dat 파일을 batch_job_flow 에 넣기 (배치 선후행, tbatchJobFlowUpload.js 참고)
//   GET /batchchain/related  스크립트 1개의 연관정보 (rsync_terastream_logs/deps 조회, tbatchChainRelated.js 참고)
// =============================================================
import express, { Router } from 'express';
import batchChain from '../model/tbatchChain.js';
import batchChainRelated from '../model/tbatchChainRelated.js';
import batchChainFlow from '../model/tbatchChainFlow.js';
import batchChainNeighbor from '../model/tbatchChainNeighbor.js';
import batchJobFlowUpload from '../model/tbatchJobFlowUpload.js';

const router = Router();

const PAGE_SIZES = [10, 30, 50, 100, 300, 500];   // 화면(src/lib/components/batchChain.ts)의 PAGE_SIZES 와 같아야 함
const SORT_KEYS = ['chain', 'cnt', 'upd'];   // servers/model/tbatchChainCommon.js 의 SORT_COLUMNS 와 같아야 함
const LIST_SORT = { sort: 'upd', dir: 'desc' };    // 배치체인의 기본 정렬
const FLOW_SORT = { sort: 'chain', dir: 'asc' };   // 파일흐름의 기본 정렬
const MAX_PAGE = 100000;
const MAX_UPLOAD_SIZE = '100mb';   // 업로드 파일의 최대 크기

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

// ---------- 두 목록(배치체인, 파일흐름)의 공통 조건 ----------
function readConditions(query) {
    const keyword = optionalText(query.keyword, '검색어');
    const chainId = optionalText(query.chainId, '체인ID');
    const jobId = optionalText(query.jobId, '스크립트명');
    const bizCd = optionalText(query.bizCd, '업무코드');
    const useYn = query.useYn === undefined ? 'Y' : query.useYn;   // '' = 전체
    if (!['Y', 'N', ''].includes(useYn)) throw badRequest('사용여부 값이 올바르지 않습니다.');
    return { keyword, chainId, jobId, bizCd, useYn };
}

function readInOutFilters(query) {
    const connectionStatus = optionalText(query.connectionStatus, '연결상태', 20) || 'all';
    if (!['all', 'connected', 'unconnected'].includes(connectionStatus)) {
        throw badRequest('연결상태 값이 올바르지 않습니다.');
    }
    return {
        department: optionalText(query.department, '부서', 255),
        bizCode: optionalText(query.bizCode, '업무코드', 255),
        jobName: optionalText(query.jobName, 'Job명', 255),
        inFileName: optionalText(query.inFileName, 'IN파일명', 255),
        outFileName: optionalText(query.outFileName, 'OUT파일명', 255),
        sourceName: optionalText(query.sourceName, '소스명', 255),
        connectionStatus,
    };
}

// 정렬을 보내지 않으면 화면별 기본 정렬(defaults)을 사용
function readSort(query, defaults) {
    const sort = query.sort === undefined ? defaults.sort : query.sort;
    if (!SORT_KEYS.includes(sort)) throw badRequest('정렬 기준이 올바르지 않습니다.');
    const dir = query.dir === undefined ? defaults.dir : query.dir;
    if (!['asc', 'desc'].includes(dir)) throw badRequest('정렬 방향이 올바르지 않습니다.');
    return { sort, dir };
}

function readPaging(query) {
    const size = query.size === undefined ? 10 : Number(query.size);
    if (!PAGE_SIZES.includes(size)) throw badRequest(`페이지당 건수는 ${PAGE_SIZES.join(', ')} 중에서 선택해 주세요.`);
    const page = query.page === undefined ? 1 : Number(query.page);
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) throw badRequest('페이지 번호가 올바르지 않습니다.');
    return { page, size };
}

// ---------- API ----------
router.get('/', async (req, res) => {
    try {
        res.json(await batchChain.findPage({ ...readConditions(req.query), ...readSort(req.query, LIST_SORT), ...readPaging(req.query) }));
    } catch (error) {
        handleError(res, error, '배치 체인 목록 조회에 실패했습니다.', '배치 체인 목록 조회 오류:');
    }
});

router.get('/flow', async (req, res) => {
    try {
        res.json(await batchChainFlow.findPage({ ...readConditions(req.query), ...readSort(req.query, FLOW_SORT), ...readPaging(req.query) }));
    } catch (error) {
        handleError(res, error, '배치 체인 파일흐름 조회에 실패했습니다.', '배치 체인 파일흐름 조회 오류:');
    }
});

router.get('/scripts', async (req, res) => {
    try {
        const keyword = optionalText(req.query.keyword, '작업명');
        const jobDesc = optionalText(req.query.jobDesc, '작업내용');
        const appCd = optionalText(req.query.appCd, '업무코드');
        const deptCd = optionalText(req.query.deptCd, '부서');
        res.json(await batchChainNeighbor.findScripts({ keyword, jobDesc, appCd, deptCd }));
    } catch (error) {
        handleError(res, error, '작업 목록 조회에 실패했습니다.', '배치 선후행 작업 목록 조회 오류:');
    }
});

router.get('/neighbors', async (req, res) => {
    try {
        const jobId = optionalText(req.query.jobId, '작업명', 100);
        if (!jobId) throw badRequest('작업명을 입력해 주세요.');
        res.json(await batchChainNeighbor.findNeighbors(jobId));
    } catch (error) {
        handleError(res, error, '선행·후행 작업 조회에 실패했습니다.', '배치 선후행 선행·후행 조회 오류:');
    }
});

router.post('/jobflow/upload', express.raw({ type: 'application/octet-stream', limit: MAX_UPLOAD_SIZE }), async (req, res) => {
    try {
        if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('빈 파일입니다. 내용이 있는 .dat 파일을 골라 주세요.');
        res.json(await batchJobFlowUpload.uploadFile(req.body));
    } catch (error) {
        handleError(res, error, '파일을 넣지 못했습니다. 서버 로그를 확인해 주세요.', '배치 선후행 파일 업로드 오류:');
    }
});

router.get('/inout', async (req, res) => {
    try {
        const { useYn } = readConditions(req.query);
        res.json(await batchChainFlow.findInOutPage({
            ...readInOutFilters(req.query),
            useYn,
            ...readPaging(req.query),
        }));
    } catch (error) {
        handleError(res, error, '배치 IN/OUT 파일흐름 조회에 실패했습니다.', '배치 IN/OUT 파일흐름 조회 오류:');
    }
});

router.get('/inout/export', async (req, res) => {
    try {
        const { useYn } = readConditions(req.query);
        res.json(await batchChainFlow.findInOutPage({
            ...readInOutFilters(req.query),
            useYn,
            page: 1,
            size: 1,
            includeAll: true,
        }));
    } catch (error) {
        handleError(res, error, '배치 IN/OUT 파일흐름 엑셀용 조회에 실패했습니다.', '배치 IN/OUT 파일흐름 엑셀용 조회 오류:');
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
