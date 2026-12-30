import express from 'express';
import cors from 'cors';
import path from 'path';
import { notFound, errorHandler } from './middle/errors.js';
import { fileURLToPath } from "url";
import logonchk from './cntr/logonchk.js';
import dashboard from './cntr/dashBoard.js';
import performcomposit from './cntr/performComposit.js';
import performdetail from './cntr/performDetail.js';
import testcomposit from './cntr/testComposit.js';
import testdetail from './cntr/testDetail.js';
import transformboard from './cntr/transformBoard.js';
import transformscenario from './cntr/transformScenario.js';
import loaddataverifyresult from './cntr/loadDataVerifyResult.js';
import useruploadmanagement from './cntr/userUploadManagement.js';
import dataManagement from './cntr/dataManagement.js';
import scenariouploadmanagement from './cntr/scenarioUploadManagement.js';
import performManagement from './cntr/performManagement.js';
import dataVerification from './cntr/dataVerification.js';
import fileVerify from './cntr/fileVerify.js';
import dependencyTrace from './cntr/dependencyTrace.js';
import comCode from './cntr/comCode.js';
import transferHistory from './cntr/transferHistory.js';
import parserRules from './cntr/parserRules.js';
import batchJob from './cntr/batchJob.js';
import batchChain from './cntr/batchChain.js';
import envCode from './cntr/envCode.js';
import execScript from './cntr/execScript.js';
import serviceLog from './cntr/serviceLog.js';
import { requestLog, watchServerDown } from './middle/requestLog.js';
import { adminOnly } from './middle/adminOnly.js';
import tlogon from './model/tlogon.js';
import { sqlRequestContext } from './db/sqlLogging.js';
import { prepareSourceSummary } from './model/tsourceSummary.js';

const app = express();
const port = process.argv[2] ?? process.env.DMONPORT ?? 5880;

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const __filename = fileURLToPath(import.meta.url);

app.set('trust proxy', true);
app.use(cors());

console.log(__dirname);
app.use(express.static(path.join(__dirname, "../dist")));

// 화면 파일(위의 static)을 뺀 모든 요청을 서비스 로그로 남깁니다. 잘못된 JSON 도 남도록 express.json 보다 먼저 둡니다.
app.use(requestLog);
watchServerDown();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

//app.use(express.static('public'));
app.use((req, res, next) => {
   // console.log(req.originalUrl, req.query) ;
   // SQL 로그에 요청 경로를 연결하되 쿼리 문자열의 값은 기록하지 않습니다.
   sqlRequestContext.run({ method: req.method, path: req.path }, () => next());
});

// 등록·수정·삭제·업로드·실행은 관리자만. 아래의 모든 주소에 적용되도록 주소들보다 먼저 둡니다.
app.use(adminOnly(tlogon.isAdmin));

app.get('/', (req, res) => {
   res.sendFile(path.resolve(__dirname, '../dist', 'index.html'));
});

app.use('/logonchk', logonchk);
app.use('/dashboard', dashboard);
app.use('/performcomposit', performcomposit);
app.use('/performdetail', performdetail);
app.use('/testcomposit', testcomposit);
app.use('/testdetail', testdetail);
app.use('/transformboard', transformboard);
app.use('/transformscenario', transformscenario);
app.use('/loaddataverifyresult', loaddataverifyresult);
app.use('/useruploadmanagement', useruploadmanagement);
app.use('/dataManagement', dataManagement);
app.use('/performManagement', performManagement);
app.use('/scenarioUploadManagement', scenariouploadmanagement);
app.use('/dataverification', dataVerification);
app.use('/fileverify', fileVerify);
app.use('/dependencytrace', dependencyTrace);
app.use('/comcode', comCode);
app.use('/trnshistory', transferHistory);
app.use('/parserules', parserRules);
app.use('/batchjobs', batchJob);
app.use('/batchchain', batchChain);
app.use('/envcode', envCode);
app.use('/execscript', execScript);
app.use('/servicelog', serviceLog);

app.listen(port, '0.0.0.0', () => {
   console.log(`Server is up at port ${port}`);
   void prepareSourceSummary(); // 소스 통계는 세는 데 오래 걸릴 수 있어 미리 세어 둠
});

app.use(notFound);
app.use(errorHandler);
