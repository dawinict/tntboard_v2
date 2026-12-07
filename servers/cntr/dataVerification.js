import { Router } from 'express';
import tverifyRawLog from '../model/tverifyRawLog.js';

const router = Router();

/**
 * 왼쪽 선택 목록에 사용할 고유 작업 실행 목록을 제공합니다.
 */
router.get('/history', async (req, res) => {
    try {
        const rows = await tverifyRawLog.findExecutions();
        res.json(rows);
    } catch (err) {
        console.error('데이터 검증 이력 조회 오류:', err);
        res.status(500).json({ message: '데이터 검증 이력 조회에 실패했습니다.' });
    }
});

/**
 * 작업명 선택 목록을 제공합니다.
 */
router.get('/jobs', async (req, res) => {
    try {
        const rows = await tverifyRawLog.findJobNames();
        res.json(rows);
    } catch (err) {
        console.error('데이터 검증 작업명 조회 오류:', err);
        res.status(500).json({ message: '작업명 조회에 실패했습니다.' });
    }
});

/**
 * 날짜, 작업명, 실행 차수로 로그를 제한해 피벗 원본 행을 제공합니다.
 */
router.get('/', async (req, res) => {
    const { odate, jobName, execSeq } = req.query;
    const { bizSeCd, deptSeCd } = req.query;

    // URL 쿼리 배열이나 객체가 SQL 조건으로 전달되지 않도록 단일 문자열만 받습니다.
    if (typeof odate !== 'string' || typeof jobName !== 'string' || typeof execSeq !== 'string') {
        return res.status(400).json({ message: '일자, 작업명, 실행 차수를 모두 입력해 주세요.' });
    }
    if (
        (bizSeCd !== undefined && typeof bizSeCd !== 'string') ||
        (deptSeCd !== undefined && typeof deptSeCd !== 'string') ||
        (typeof bizSeCd === 'string' && bizSeCd.length > 50) ||
        (typeof deptSeCd === 'string' && deptSeCd.length > 50) ||
        typeof deptSeCd !== 'string' || !deptSeCd.trim()
    ) {
        return res.status(400).json({ message: '부서명을 선택해 주세요.' });
    }

    // 저장된 일자는 YYYYMMDD이며, 실행 차수는 숫자 형식만 허용합니다.
    const normalizedDate = odate.replaceAll('-', '');
    if (!/^\d{8}$/.test(normalizedDate) || !/^\d+$/.test(execSeq) || !jobName.trim()) {
        return res.status(400).json({ message: '일자는 YYYYMMDD, 실행 차수는 숫자로 입력해 주세요.' });
    }

    try {
        const rows = await tverifyRawLog.findLogs({
            odate: normalizedDate,
            jobName: jobName.trim(),
            execSeq,
            bizSeCd: typeof bizSeCd === 'string' ? bizSeCd.trim() : '',
            deptSeCd: typeof deptSeCd === 'string' ? deptSeCd.trim() : ''
        });
        res.json(rows);
    } catch (err) {
        console.error('데이터 검증 로그 조회 오류:', err);
        res.status(500).json({ message: '데이터 검증 로그 조회에 실패했습니다.' });
    }
});

export default router;
