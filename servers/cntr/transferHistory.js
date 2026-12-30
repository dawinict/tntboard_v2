import { Router } from 'express';
import transferHistory from '../model/ttransferHistory.js';

const router = Router();

// io: 보여 줄 파일 구분. 비우면 모두 보여 줌
const isIo = (io) => io === undefined || io === 'IN' || io === 'OUT';
const IO_ERROR = 'io 는 IN 또는 OUT 만 넣을 수 있습니다.';

router.get('/', async (req, res) => {
    const {
        trns_dt: trnsDt,
        trns_se: trnsSe,
        biz_se_cd: bizSeCd,
        io,
        with_none: withNone
    } = req.query;
    if (!isIo(io)) return res.status(400).json({ message: IO_ERROR });
    if (
        (trnsDt !== undefined && typeof trnsDt !== 'string') ||
        (trnsSe !== undefined && typeof trnsSe !== 'string') ||
        (bizSeCd !== undefined && typeof bizSeCd !== 'string')
    ) {
        return res.status(400).json({ message: '조회 조건은 각각 하나의 값만 입력해 주세요.' });
    }

    const normalizedDate = trnsDt ? trnsDt.replaceAll('-', '') : '';
    if (normalizedDate && !/^\d{8}$/.test(normalizedDate)) {
        return res.status(400).json({ message: '이관일은 YYYY-MM-DD 형식으로 입력해 주세요.' });
    }
    if (trnsSe && trnsSe.length > 20) {
        return res.status(400).json({ message: '이관구분은 20자 이내로 입력해 주세요.' });
    }
    if (bizSeCd && bizSeCd.length > 50) {
        return res.status(400).json({ message: '업무구분코드는 50자 이내로 입력해 주세요.' });
    }
    try {
        const rows = await transferHistory.findMasters({
            trnsDt: normalizedDate,
            trnsSe: trnsSe || '',
            bizSeCd: bizSeCd || '',
            io,
            withNone: withNone === 'Y'
        });
        res.json(rows);
    } catch (error) {
        console.error('이관 이력 조회 오류:', error);
        res.status(500).json({ message: '이관 이력 조회에 실패했습니다.' });
    }
});

// IN · OUT · 구분 없음 파일 수
router.get('/io_counts', async (req, res) => {
    try {
        res.json(await transferHistory.countByIo());
    } catch (error) {
        console.error('IN/OUT 구분별 파일 수 조회 오류:', error);
        res.status(500).json({ message: 'IN/OUT 구분별 파일 수 조회에 실패했습니다. 서버 로그를 확인해 주세요.' });
    }
});

router.get('/details', async (req, res) => {
    const { trns_dt: trnsDt, trns_se: trnsSe, trns_deg: trnsDeg, io, with_none: withNone } = req.query;
    if (!isIo(io)) return res.status(400).json({ message: IO_ERROR });
    const degree = typeof trnsDeg === 'string' ? Number(trnsDeg) : NaN;
    if (
        typeof trnsDt !== 'string' || !/^\d{8}$/.test(trnsDt.replaceAll('-', '')) ||
        typeof trnsSe !== 'string' || !trnsSe.trim() || trnsSe.length > 20 ||
        !Number.isSafeInteger(degree) || degree < 0
    ) {
        return res.status(400).json({ message: '상세 이력 조회 조건이 올바르지 않습니다.' });
    }

    try {
        const rows = await transferHistory.findDetails({
            trnsDt: trnsDt.replaceAll('-', ''),
            trnsSe,
            trnsDeg: degree,
            io,
            withNone: withNone === 'Y'
        });
        res.json(rows);
    } catch (error) {
        console.error('이관 상세 이력 조회 오류:', error);
        res.status(500).json({ message: '이관 상세 이력 조회에 실패했습니다.' });
    }
});

export default router;
