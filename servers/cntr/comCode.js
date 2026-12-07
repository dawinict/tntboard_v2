import { Router } from 'express';
import comCode from '../model/tcomCode.js';

const router = Router();

router.get('/', async (req, res) => {
    try {
        res.json(await comCode.list());
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: '공통 코드를 조회하지 못했습니다.' });
    }
});

router.post('/save', async (req, res) => {
    try {
        await comCode.save(req.body);
        res.json({ rdata: 1 });
    } catch (error) {
        console.error(error);
        res.status(error.status || 500).json({ message: error.message });
    }
});

router.delete('/', async (req, res) => {
    try {
        await comCode.softDelete(req.body);
        res.json({ rdata: 1 });
    } catch (error) {
        console.error(error);
        res.status(error.status || 500).json({ message: error.message });
    }
});

export default router;
