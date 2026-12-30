// =============================================================
// adminOnly.js — 등록 · 수정 · 삭제 · 파일 업로드 · 실행은 관리자만
//   조회(GET)가 아닌 요청은 모두 막고, 관리자가 보낸 것만 통과시킵니다. 사용자 목록은 조회도 관리자만 됩니다.
//   그래서 저장 기능을 새로 만들어도 따로 적지 않아도 관리자 전용이 됩니다.
//   누가 보냈는지는 로그인할 때 서버가 준 출입증(token)으로 압니다. 화면이 적어 보내는 아이디는 믿지 않습니다.
//   출입증은 서버 메모리에만 있어서, 서버를 다시 켜면 모두 다시 로그인해야 합니다.
// =============================================================
import { randomBytes } from 'node:crypto';

// ===== 설정 =====
const KEEP_LOGIN = 12 * 60 * 60 * 1000;   // 마지막 저장(또는 로그인) 뒤 출입증이 살아 있는 시간 (12시간)

// 조회가 아닌 방식(POST)으로 보내지만 누구나 쓸 수 있는 주소
const OPEN_TO_ALL = new Set([
    '/logonchk',                                // 로그인
    '/logonchk/cp',                             // 본인 비밀번호 변경 (변경 전 비밀번호를 확인함)
    '/dependencytrace/top-down/transfer-status', // 이관 상태 조회 (저장하지 않음)
]);
// 조회도 관리자만 할 수 있는 주소 (이 주소로 시작하는 것 모두)
const ADMIN_READ = ['/useruploadmanagement'];   // 사용자 목록
const READ_METHODS = new Set(['GET', 'HEAD']);

const logins = new Map();   // 출입증 → { userKey, expiresAt }

/** 로그인에 성공한 사용자에게 출입증을 줌. userKey 는 tuser.pkey */
export function issueToken(userKey) {
    const now = Date.now();
    for (const [token, login] of logins) if (login.expiresAt < now) logins.delete(token);
    const token = randomBytes(32).toString('hex');
    logins.set(token, { userKey, expiresAt: now + KEEP_LOGIN });
    return token;
}

function findLogin(token) {
    const login = logins.get(token);
    if (!login || login.expiresAt < Date.now()) return null;
    login.expiresAt = Date.now() + KEEP_LOGIN;
    return login;
}

function isOpen(req) {
    const path = req.path.toLowerCase().replace(/\/$/, '');
    if (req.method === 'OPTIONS') return true;
    if (READ_METHODS.has(req.method)) return !ADMIN_READ.some((start) => path === start || path.startsWith(`${start}/`));
    return req.method === 'POST' && OPEN_TO_ALL.has(path);
}

/** isAdmin(userKey): 지금 관리자인지 DB 에서 확인. 권한을 빼면 다시 로그인하지 않아도 바로 막힘 */
export function adminOnly(isAdmin) {
    return async (req, res, next) => {
        if (isOpen(req)) return next();
        const login = findLogin(req.get('x-login-token'));
        if (!login) return res.status(401).json({ message: '로그인이 끊겼습니다. 다시 로그인해 주세요.' });
        let allowed = false;
        try {
            allowed = await isAdmin(login.userKey);
        } catch (error) {
            console.error('관리자인지 확인하지 못했습니다:', error.message);
            return res.status(500).json({ message: '관리자인지 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
        }
        if (!allowed) return res.status(403).json({ message: '관리자만 할 수 있습니다.' });
        next();
    };
}
