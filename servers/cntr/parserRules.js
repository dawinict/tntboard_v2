import { Router } from 'express';
import parserRules from '../model/tparserRules.js';

const router = Router();

function parseRuleId(value) {
    const ruleId = Number(value);
    if (!Number.isSafeInteger(ruleId) || ruleId < 1) {
        const error = new Error('룰 ID가 올바르지 않습니다.');
        error.status = 400;
        throw error;
    }
    return ruleId;
}

router.get('/', async (req, res) => {
    try {
        res.json(await parserRules.list());
    } catch (error) {
        console.error('파서 룰 조회 오류:', error);
        res.status(500).json({ message: '파서 룰 조회에 실패했습니다.' });
    }
});

router.post('/', async (req, res) => {
    try {
        const ruleId = await parserRules.save(req.body);
        res.status(201).json({ rule_id: ruleId });
    } catch (error) {
        console.error('파서 룰 등록 오류:', error);
        res.status(error.status || 500).json({
            message: error.status ? error.message : '파서 룰 등록에 실패했습니다.',
        });
    }
});

router.put('/:ruleId', async (req, res) => {
    try {
        const ruleId = parseRuleId(req.params.ruleId);
        await parserRules.save(req.body, ruleId);
        res.json({ rule_id: ruleId });
    } catch (error) {
        console.error('파서 룰 수정 오류:', error);
        res.status(error.status || 500).json({
            message: error.status ? error.message : '파서 룰 수정에 실패했습니다.',
        });
    }
});

router.delete('/:ruleId', async (req, res) => {
    try {
        await parserRules.remove(parseRuleId(req.params.ruleId));
        res.json({ rdata: 1 });
    } catch (error) {
        console.error('파서 룰 삭제 오류:', error);
        res.status(error.status || 500).json({
            message: error.status ? error.message : '파서 룰 삭제에 실패했습니다.',
        });
    }
});

export default router;
