import {Router} from 'express';
import tdatacode from '../model/tdatacode.js';
import tdatatr from '../model/tdatatr.js';
import tdatasql from '../model/tdatasql.js';
import tdeptFileCnt from '../model/tdeptFileCnt.js';
 
const router = Router() ;

router.get('/', async function (req, res, next) {
    const rdata = await tdatacode.tdatalist() ;
    res.json(rdata) ;
});

router.get('/loaddata_list', async function (req, res, next) {
    // console.log("req.query.did : " + req.query.did);

    const rdata = await tdatatr.tdatachklist(req) ;
    res.json(rdata) ;
});

router.get('/loaddata_checkres', async function (req, res, next) {
    // console.log("req.query.did : " + req.query.did);

    const rdata = await tdatasql.tdatachkresult(req) ;
    res.json(rdata) ;
});


router.get('/loaddata_checkreslist', async function (req, res, next) {
    // console.log("req.query.did : " + req.query.did);

    const rdata = await tdatasql.tdatachkresultlist(req) ;
    res.json(rdata) ;
});

// 고른 차수의 부서별 IN/OUT 파일 건수. 홈 차트와 같은 표를 읽음
router.get('/dept_file_cnt', async function (req, res, next) {
    const did = Number(req.query.did) ;
    if (!Number.isInteger(did) || did < 1) {
        return res.status(400).json({ message: '차수를 확인하지 못했습니다. 왼쪽 목록에서 차수를 다시 골라 주세요.' }) ;
    }
    try {
        res.json(await tdeptFileCnt.findByDid(did)) ;
    } catch (err) {
        console.error('이관결과 부서별 파일 건수 조회 오류:', err) ;
        res.status(500).json({ message: '부서별 파일 건수를 읽지 못했습니다. DB 의 dept_file_cnt 표를 확인해 주세요.' }) ;
    }
});

export default router;
