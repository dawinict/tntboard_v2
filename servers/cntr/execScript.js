// =============================================================
// execScript.js — 스크립트 실행 관리 / 실행 API
//   [관리]
//   GET    /execscript/scripts                 스크립트 목록 (?used=Y 이면 사용중만)
//   POST   /execscript/scripts/save            등록(id 없음) / 수정(id 있음)
//   DELETE /execscript/scripts/:id             삭제 (파라메터도 함께)
//   GET    /execscript/scripts/:id/params      파라메터 목록
//   POST   /execscript/params/save             등록 / 수정
//   DELETE /execscript/params/:id              삭제
//   GET    /execscript/values                  값 목록 (?paramType=&bizSeCd=, bizSeCd=공통 이면 공통 값만)
//   GET    /execscript/values/options          값 등록용 선택 목록 (파라메터유형, 업무코드)
//   POST   /execscript/values/save             등록(id 없음) / 수정(id 있음). script_id 가 있으면 그 스크립트 전용 값
//   POST   /execscript/values/import           .dat(CSV) 업로드 (text/plain, 첫 행 BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE, BIZ_SE_CD 비우면 공통)
//   DELETE /execscript/values                  여러 건 삭제 { ids: [값 ID] }
//   [실행]
//   GET    /execscript/scripts/:id/blocks      실행 블록
//   POST   /execscript/run                     실행 { scriptId, blockKey, values, user } → { runId }
//   GET    /execscript/runs/:runId/stream      실행 출력 (Server-Sent Events: out / end)
//   GET    /execscript/runs                    실행 이력 (?scriptId=)
//   GET    /execscript/runs/:runId             실행 이력 1건 (출력 포함)
// =============================================================
import express, { Router } from 'express';
import texecScript from '../model/texecScript.js';
import execRunner from '../model/execRunner.js';

const router = Router();

function handleError(res, error, fallback) {
    if (!error.status) console.error(fallback, error);
    res.status(error.status || 500).json({
        message: error.status ? error.message : fallback,
        ...(error.errors ? { errors: error.errors } : {}),
    });
}

// 응답 처리 공통: handler 결과를 JSON 으로, 오류는 fallback 메시지로
const handle = (fallback, handler) => async (req, res) => {
    try {
        res.json(await handler(req));
    } catch (error) {
        handleError(res, error, fallback);
    }
};

// ---------- 관리 ----------
router.get('/scripts', handle('스크립트 목록을 조회하지 못했습니다.',
    (req) => texecScript.listScripts({ onlyUsed: req.query.used === 'Y' })));
router.post('/scripts/save', handle('스크립트를 저장하지 못했습니다.',
    async (req) => ({ rdata: 1, id: await texecScript.saveScript(req.body) })));
router.delete('/scripts/:id', handle('스크립트를 삭제하지 못했습니다.',
    async (req) => ({ rdata: 1, deleted: await texecScript.removeScript(req.params.id) })));
router.get('/scripts/:id/params', handle('파라메터 목록을 조회하지 못했습니다.',
    (req) => texecScript.listParams(req.params.id)));

router.post('/params/save', handle('파라메터를 저장하지 못했습니다.',
    async (req) => ({ rdata: 1, id: await texecScript.saveParam(req.body) })));
router.delete('/params/:id', handle('파라메터를 삭제하지 못했습니다.',
    async (req) => ({ rdata: 1, deleted: await texecScript.removeParam(req.params.id) })));

router.get('/values/options', handle('선택 목록을 조회하지 못했습니다.', () => texecScript.valueOptions()));
router.get('/values', handle('파라메터 값을 조회하지 못했습니다.', (req) => texecScript.listValues({
    paramType: typeof req.query.paramType === 'string' ? req.query.paramType.trim().slice(0, 50) : '',
    bizSeCd: typeof req.query.bizSeCd === 'string' ? req.query.bizSeCd.trim().slice(0, 50) : '',
})));
router.post('/values/save', handle('파라메터 값을 저장하지 못했습니다.',
    async (req) => ({ rdata: 1, id: await texecScript.saveValue(req.body) })));
router.post('/values/import', express.text({ type: ['text/csv', 'text/plain'], limit: '1gb', defaultCharset: 'utf-8' }), handle('파일을 등록하지 못했습니다.',
    (req) => texecScript.importValues(req.body)));
router.delete('/values', handle('파라메터 값을 삭제하지 못했습니다.',
    async (req) => ({ rdata: 1, deleted: await texecScript.removeValues(req.body) })));

// ---------- 실행 ----------
router.get('/scripts/:id/blocks', handle('실행 정보를 조회하지 못했습니다.', (req) => texecScript.buildBlocks(req.params.id)));
router.post('/run', handle('스크립트를 실행하지 못했습니다.', (req) => execRunner.start(req.body)));

router.get('/runs', handle('실행 이력을 조회하지 못했습니다.', (req) => {
    const scriptId = Number(req.query.scriptId);
    return texecScript.listRuns({ scriptId: Number.isInteger(scriptId) && scriptId > 0 ? scriptId : null });
}));
router.get('/runs/:runId', handle('실행 이력을 조회하지 못했습니다.', (req) => texecScript.getRun(req.params.runId)));

router.get('/runs/:runId/stream', async (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
    });
    const send = (event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

    const unsubscribe = execRunner.subscribe(req.params.runId, (event) => {
        send(event);
        if (event.type === 'end') res.end();
    });
    if (unsubscribe) {
        req.on('close', unsubscribe);
        return;
    }
    // 메모리에 없으면 (서버 재시작 · 오래전 실행) 이력에서 보냄
    try {
        const run = await texecScript.getRun(req.params.runId);
        if (run.output) send({ type: 'out', data: run.output });
        send({ type: 'end', status: run.status === 'RUNNING' ? 'FAIL' : run.status, exitCode: run.exit_code ?? -1 });
    } catch (error) {
        send({ type: 'end', status: 'FAIL', exitCode: -1, message: error.message });
    }
    res.end();
});

export default router;
