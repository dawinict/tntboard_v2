// =============================================================
// requestLog.js — 서버로 들어오는 모든 요청을 서비스 로그로 남김
//   누가 · 언제 · 어느 화면에서 · 어떤 서비스를 · 얼마나 걸려서 · 성공했는지
//   사용자와 화면 이름은 화면이 요청에 붙여 보낸 값입니다. (src/requestInfo.js)
//   로그를 남기다 오류가 나도 요청은 그대로 처리됩니다.
// =============================================================
import { addLog, writeBeforeExit } from '../model/serviceLogFile.js';
import { RESULT, failReason, safeParams, safeReason, serviceName, timeText } from '../model/serviceLogRules.js';

const MAX_NAME = 50;            // 사용자·화면 이름의 최대 길이
const MAX_ADDRESS = 300;        // 주소의 최대 길이
const running = new Set();      // 아직 끝나지 않은 요청 (서버가 꺼질 때 남기려고 보관)

/** 화면이 보낸 이름. 한글은 머리글(header)에 그대로 넣을 수 없어 변환돼 있음 */
function readName(req, header) {
    try {
        return decodeURIComponent(req.get(header) ?? '').slice(0, MAX_NAME);
    } catch {
        return '';
    }
}

/** 로그인 전에는 사용자 이름이 없으므로 로그인 요청에 담긴 아이디를 씀 (변환 방식은 tlogon.js 와 같음) */
function readUser(req, address) {
    const isLogin = /^\/logonchk(\/|$)/i.test(address);
    const sentId = isLogin ? req.body?.usrid : null;
    if (typeof sentId !== 'string') return readName(req, 'x-user-id');
    return Buffer.from(sentId.slice(1), 'base64').toString('utf8').slice(0, MAX_NAME);
}

function makeEntry(request, result, reason) {
    const { req, address, startedAt, startTick } = request;
    return {
        at: timeText(startedAt),
        user: readUser(req, address),
        ip: (req.ip ?? '').replace(/^::ffff:/, ''),
        screen: readName(req, 'x-screen-name'),
        service: serviceName(address),
        method: req.method,
        path: address.slice(0, MAX_ADDRESS),
        params: safeParams(req.query, req.body),
        ms: Math.round(performance.now() - startTick),
        status: request.res.headersSent ? request.res.statusCode : null,
        result,
        reason,
    };
}

/** 실행 출력처럼 계속 열어 두는 요청은 화면이 먼저 닫아도 정상 */
const isStream = (res) => String(res.getHeader('content-type') ?? '').startsWith('text/event-stream');

function finishedEntry(request) {
    const { res, address, answer } = request;
    if (isStream(res)) return { ...makeEntry(request, RESULT.OK, ''), stream: true };
    if (!res.writableFinished) return makeEntry(request, RESULT.CANCEL, '답을 받기 전에 화면에서 요청을 끊음');
    const reason = failReason(address, res.statusCode, answer);
    return makeEntry(request, reason ? RESULT.FAIL : RESULT.OK, reason);
}

/** 답(JSON) 내용으로 실패를 알 수 있게 res.json 이 받은 값을 기억해 둠 */
function rememberAnswer(request) {
    const { res } = request;
    const sendJson = res.json;
    res.json = (answer) => {
        request.answer = answer;
        return sendJson.call(res, answer);
    };
}

export function requestLog(req, res, next) {
    const address = req.originalUrl.split('?')[0];
    const request = { req, res, address, startedAt: new Date(), startTick: performance.now(), answer: null };
    running.add(request);
    rememberAnswer(request);
    res.once('close', () => {
        running.delete(request);
        try {
            addLog(finishedEntry(request));
        } catch (error) {
            console.error('서비스 로그를 남기지 못했습니다:', error.message);
        }
    });
    next();
}

/** 오류로 서버가 꺼질 때, 처리 중이던 요청을 남김. 서버가 꺼지는 것을 막지는 않음 */
function logServerDown(error) {
    const reason = `서버가 꺼짐: ${safeReason(error?.message ?? error)}`;
    for (const request of running) addLog(makeEntry(request, RESULT.DOWN, reason));
    running.clear();
    writeBeforeExit();
}

/** 서버를 켤 때 한 번만 부름 */
export function watchServerDown() {
    process.on('uncaughtExceptionMonitor', logServerDown);
    process.on('exit', writeBeforeExit);
}
