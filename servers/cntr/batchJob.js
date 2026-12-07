import { Router } from 'express';
import express from 'express';
import batchJob from '../model/tbatchJob.js';

const router = Router();

function requiredCode(value, field) {
    if (typeof value !== 'string' || !value.trim() || value.length > 50) {
        const error = new Error(`${field}을(를) 선택해 주세요.`);
        error.status = 400;
        throw error;
    }
    return value.trim();
}

function parseSeq(value) {
    const seq = Number(value);
    if (!Number.isSafeInteger(seq) || seq < 1) {
        const error = new Error('작업 순번이 올바르지 않습니다.');
        error.status = 400;
        throw error;
    }
    return seq;
}

function handleError(res, error, fallback, context) {
    console.error(context, error);
    res.status(error.status || 500).json({
        message: error.status ? error.message : fallback,
    });
}

router.get('/shells', async (req, res) => {
    try {
        const bizSeCd = requiredCode(req.query.bizSeCd, '업무코드');
        res.json(await batchJob.findShells({ bizSeCd }));
    } catch (error) {
        handleError(res, error, '쉘 파일 목록 조회에 실패했습니다.', '배치 작업 쉘 파일 조회 오류:');
    }
});

router.get('/', async (req, res) => {
    try {
        const deptSeCd = requiredCode(req.query.deptSeCd, '부서');
        const bizSeCd = requiredCode(req.query.bizSeCd, '업무코드');
        const jobId = req.query.jobId === undefined ? '' : requiredCode(req.query.jobId, '작업ID');
        const regDateTime = req.query.regDateTime === undefined || req.query.regDateTime === ''
            ? ''
            : batchJob.normalizeQueryDateTime(req.query.regDateTime, '등록일시');
        res.json(await batchJob.findMasters({
            deptSeCd,
            bizSeCd,
            jobId,
            regDateTime
        }));
    } catch (error) {
        handleError(res, error, '배치 작업 목록 조회에 실패했습니다.', '배치 작업 목록 조회 오류:');
    }
});

router.post('/', async (req, res) => {
    try {
        const jobId = await batchJob.saveMaster(req.body);
        res.status(201).json({ jobId });
    } catch (error) {
        handleError(res, error, '배치 작업 등록에 실패했습니다.', '배치 작업 등록 오류:');
    }
});

router.post('/import', express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }), async (req, res) => {
    try {
        if (typeof req.body !== 'string') {
            const error = new Error('CSV 형식의 .dat 파일을 업로드해 주세요.');
            error.status = 400;
            throw error;
        }
        const importedCount = await batchJob.importMasters(req.body);
        res.status(201).json({ importedCount });
    } catch (error) {
        handleError(res, error, '배치 작업 목록 파일 등록에 실패했습니다.', '배치 작업 목록 파일 등록 오류:');
    }
});

router.put('/:jobId', async (req, res) => {
    try {
        const jobId = requiredCode(req.params.jobId, '작업ID');
        await batchJob.saveMaster(req.body, jobId);
        res.json({ jobId });
    } catch (error) {
        handleError(res, error, '배치 작업 수정에 실패했습니다.', '배치 작업 수정 오류:');
    }
});

router.delete('/:jobId', async (req, res) => {
    try {
        await batchJob.removeMaster(requiredCode(req.params.jobId, '작업ID'));
        res.json({ deleted: true });
    } catch (error) {
        handleError(res, error, '배치 작업 삭제에 실패했습니다.', '배치 작업 삭제 오류:');
    }
});

router.get('/history', async (req, res) => {
    try {
        const jobId = req.query.jobId === undefined || req.query.jobId === ''
            ? ''
            : requiredCode(req.query.jobId, '작업ID');
        let deptSeCd = '';
        let bizSeCd = '';
        if (!jobId) {
            deptSeCd = requiredCode(req.query.deptSeCd, '부서');
            bizSeCd = requiredCode(req.query.bizSeCd, '업무코드');
        }
        const fromDateTime = req.query.fromDateTime === undefined || req.query.fromDateTime === ''
            ? ''
            : batchJob.normalizeQueryDateTime(req.query.fromDateTime, '조회 시작 일시');
        const toDateTime = req.query.toDateTime === undefined || req.query.toDateTime === ''
            ? ''
            : batchJob.normalizeQueryDateTime(req.query.toDateTime, '조회 종료 일시');
        if (fromDateTime && toDateTime && toDateTime < fromDateTime) {
            const error = new Error('조회 종료 일시는 시작 일시보다 빠를 수 없습니다.');
            error.status = 400;
            throw error;
        }
        res.json(await batchJob.findHistory({ jobId, deptSeCd, bizSeCd, fromDateTime, toDateTime }));
    } catch (error) {
        handleError(res, error, '배치 작업 이력 조회에 실패했습니다.', '배치 작업 이력 조회 오류:');
    }
});

router.post('/history/import', express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }), async (req, res) => {
    try {
        const jobId = requiredCode(req.query.jobId, '작업ID');
        if (typeof req.body !== 'string') {
            const error = new Error('CSV 형식의 .dat 파일을 업로드해 주세요.');
            error.status = 400;
            throw error;
        }
        const importedCount = await batchJob.importDetails(jobId, req.body);
        res.status(201).json({ importedCount });
    } catch (error) {
        handleError(res, error, '배치 작업 이력 파일 등록에 실패했습니다.', '배치 작업 이력 파일 등록 오류:');
    }
});

router.post('/history/:jobId', async (req, res) => {
    try {
        const jobId = requiredCode(req.params.jobId, '작업ID');
        const seq = await batchJob.saveDetail(jobId, req.body);
        res.status(201).json({ jobId, seq });
    } catch (error) {
        handleError(res, error, '배치 작업 회차 등록에 실패했습니다.', '배치 작업 회차 등록 오류:');
    }
});

router.put('/history/:jobId/:seq', async (req, res) => {
    try {
        const jobId = requiredCode(req.params.jobId, '작업ID');
        const seq = parseSeq(req.params.seq);
        await batchJob.saveDetail(jobId, req.body, seq);
        res.json({ jobId, seq });
    } catch (error) {
        handleError(res, error, '배치 작업 회차 수정에 실패했습니다.', '배치 작업 회차 수정 오류:');
    }
});

export default router;
