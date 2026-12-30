import {Router} from 'express';
import tperfcode from '../model/tperfcode.js';
import tperftest from '../model/tperftest.js';
import tdatatr from '../model/tdatatr.js';
import tdeptFileCnt from '../model/tdeptFileCnt.js';

const router = Router() ;

router.get('/', async function (req, res, next) {
    const rdata = await tperfcode.find() ;
    res.json(rdata) ;
});

router.get('/perftest_list', async function (req, res, next) {
    const rdata = await tperftest.tperftest_find() ;
    res.json(rdata) ;
});

router.get('/perftest_checkres', async function (req, res, next) {
    const rdata = await tperftest.tperftest_result() ;
    res.json(rdata) ;
});

router.get('/datatr_list', async function (req, res, next) {
    const rdata = await tdatatr.tdatatr_find() ;
    res.json(rdata) ;
});

router.get('/datatr_checkres', async function (req, res, next) {
    const rdata = await tdatatr.tdatatr_verify() ;
    res.json(rdata) ;
});

router.get('/dept_file_cnt', async function (req, res, next) {
    // 표가 없거나 DB 가 끊겼을 때 서버가 꺼지지 않도록 오류를 응답으로 돌려줌
    try {
        res.json(await tdeptFileCnt.findLatest()) ;
    } catch (err) {
        console.error('부서별 파일 건수 조회 오류:', err) ;
        res.status(500).json({ message: '부서별 파일 건수를 읽지 못했습니다. DB 의 dept_file_cnt 표를 확인해 주세요.' }) ;
    }
});

export default router;
