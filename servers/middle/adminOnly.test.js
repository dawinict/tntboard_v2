// 실행: node --test servers/middle/adminOnly.test.js   (DB 를 쓰지 않음)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { after, before } from 'node:test';
import express from 'express';
import { adminOnly, issueToken } from './adminOnly.js';

const ADMIN = 1;
const USER = 2;
const admins = new Set([ADMIN]);
let server;
let root;

before(async () => {
    const app = express();
    app.use(adminOnly(async (key) => {
        if (key === 'broken') throw new Error('DB 끊김');
        return admins.has(key);
    }));
    app.use((req, res) => res.json({ passed: true }));
    await new Promise((done) => { server = app.listen(0, '127.0.0.1', done); });
    root = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const send = async (method, path, token, more = {}) => {
    const headers = { ...(token ? { 'X-Login-Token': token } : {}), ...more };
    return (await fetch(root + path, { method, headers })).status;
};

/** 컨트롤러 파일에서 조회(GET)가 아닌 주소를 모두 찾음 */
function writeRoutes() {
    const folder = new URL('../cntr/', import.meta.url);
    const mounts = [...fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8')
        .matchAll(/import (\w+) from '\.\/cntr\/(\w+\.js)'/g)].map(([, name, file]) => ({ name, file }));
    const serverText = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
    return mounts.flatMap(({ name, file }) => {
        const mount = serverText.match(new RegExp(`app\\.use\\('([^']+)', ${name}\\)`))[1];
        return [...fs.readFileSync(new URL(file, folder), 'utf8').matchAll(/^router\.(post|put|delete|patch)\('([^']+)'/gm)]
            .map(([, method, path]) => ({ method: method.toUpperCase(), path: (mount + path).replace(/:\w+/g, '1') }));
    });
}

test('저장하는 주소는 모두 관리자만', async () => {
    const open = ['/logonchk/', '/logonchk/cp', '/dependencytrace/top-down/transfer-status'];
    const routes = writeRoutes().filter(({ path }) => !open.includes(path));
    assert.ok(routes.length >= 25, `찾은 주소 ${routes.length}개`);
    const [admin, user] = [issueToken(ADMIN), issueToken(USER)];
    for (const { method, path } of routes) {
        assert.equal(await send(method, path), 401, `로그인 안 함 ${method} ${path}`);
        assert.equal(await send(method, path, user), 403, `일반 사용자 ${method} ${path}`);
        assert.equal(await send(method, path, admin), 200, `관리자 ${method} ${path}`);
    }
});

test('조회, 로그인, 비밀번호 변경, 이관 상태 조회는 누구나', async () => {
    assert.equal(await send('GET', '/batchjobs'), 200);
    for (const path of ['/logonchk', '/logonchk/cp', '/dependencytrace/top-down/transfer-status']) assert.equal(await send('POST', path), 200);
    assert.equal(await send('DELETE', '/logonchk'), 401);
});

test('사용자 목록은 조회도 관리자만', async () => {
    for (const path of ['/useruploadmanagement', '/UserUploadManagement/', '/useruploadmanagement/user_list?gubun=1&searchtxt=']) {
        assert.equal(await send('GET', path), 401);
        assert.equal(await send('GET', path, issueToken(USER)), 403);
        assert.equal(await send('GET', path, issueToken(ADMIN)), 200);
    }
});

test('아이디만 관리자로 적거나 출입증을 지어내면 막음', async () => {
    assert.equal(await send('POST', '/comcode/save', null, { 'X-User-Id': 'admin' }), 401);
    assert.equal(await send('POST', '/comcode/save', 'a'.repeat(64)), 401);
});

test('관리자 권한을 빼면 바로 막음', async () => {
    const token = issueToken(ADMIN);
    admins.delete(ADMIN);
    assert.equal(await send('POST', '/comcode/save', token), 403);
    admins.add(ADMIN);
});

test('DB 확인에 실패하면 통과시키지 않음', async () => {
    assert.equal(await send('POST', '/comcode/save', issueToken('broken')), 500);
});
