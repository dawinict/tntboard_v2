// 실행: node --test servers/model/serviceLog.test.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'service-log-'));
fs.writeFileSync(path.join(folder, 'service_2020-01-01.log'), '');   // 보관 기간이 지난 파일. 정리는 처음 쓸 때 하루 한 번만 함
process.env.SERVICE_LOG_DIR = folder;   // 진짜 로그 폴더를 건드리지 않게, 아래 파일을 읽기 전에 바꿈
const { failReason, safeParams, safeReason, serviceName } = await import('./serviceLogRules.js');
const { addLog, writeWaiting } = await import('./serviceLogFile.js');
const { default: tserviceLog } = await import('./tserviceLog.js');

after(() => fs.rmSync(folder, { recursive: true, force: true }));

const row = (at, more = {}) => ({
    at, user: 'kim', ip: '10.0.0.1', screen: '홈', service: '홈', method: 'GET', path: '/dashboard',
    params: '', ms: 10, status: 200, result: 'OK', reason: '', ...more,
});
const all = { from: '2000-01-01', to: '2999-12-31', user: '', keyword: '', result: '' };

test('비밀번호는 남기지 않음', () => {
    assert.equal(safeParams({ DB_PASSWORD: 'secret1', page: '2' }, null), 'DB_PASSWORD=***  page=2');
    assert.equal(safeParams({}, { type: 'DB_PASS', value: 'secret1' }), '[보낸 항목] type, value');
    assert.equal(safeParams({ q: 'pwd=secret1 x' }, null), 'q=pwd=*** x');
    assert.equal(safeReason("Unknown column 'a'\nsql: update tuser set p=PASSWORD(?) - parameters:['secret1']"), "Unknown column 'a'");
    assert.equal(safeReason('Unexpected token S, "{"pass": secret1" is not valid JSON'), '보낸 내용이 올바른 JSON 이 아님');
});

test('성공과 실패를 답 내용으로 구분', () => {
    assert.equal(failReason('/logonchk', 200, { chk: 1, hg: 1 }), '');
    assert.equal(failReason('/logonchk', 200, { chk: 0, hg: 1 }), '비밀번호가 맞지 않음');
    assert.equal(failReason('/logonchk', 200, { chk: 1, hg: 0 }), '허가되지 않은 IP');
    assert.equal(failReason('/useruploadmanagement/user_del', 200, { rdata: 0 }), '처리하지 못함');
    assert.equal(failReason('/dashboard', 200, []), '');
    assert.equal(failReason('/dashboard', 500, null), '상태 코드 500');
    assert.equal(serviceName('/dataManagement/list'), 'Data 검증 관리');
});

test('여러 번에 나눠 읽어도 빠지거나 깨지는 줄이 없음', async () => {
    const day = '2998-01-02';
    const lines = Array.from({ length: 9000 }, (_, i) => JSON.stringify(row(`${day} 10:00:00.000`, { params: `번호=${i}`, reason: i % 100 ? '' : '찾을것' })));
    fs.writeFileSync(path.join(folder, `service_${day}.log`), `${lines.join('\n')}\n{"at":"반만 써진`);
    const first = await tserviceLog.search({ ...all, keyword: '찾을것' });
    const second = await tserviceLog.search({ ...all, keyword: '찾을것', page: 2, until: first.until });
    assert.deepEqual([first.isCut, first.total, first.rows.length, second.rows.length], [false, 90, 50, 40]);
    assert.equal(new Set([...first.rows, ...second.rows].map(({ params }) => params)).size, 90);
});

test('느린 요청 조건에서 계속 열어 두는 요청은 뺌', async () => {
    const day = '2998-01-03';
    fs.writeFileSync(path.join(folder, `service_${day}.log`), [row(`${day} 01:00:00.000`, { ms: 900 }), row(`${day} 02:00:00.000`, { ms: 900, stream: true })].map((r) => JSON.stringify(r)).join('\n'));
    assert.equal((await tserviceLog.search({ ...all, from: day, to: day, result: 'slow' })).rows.length, 1);
});

test('페이지를 넘기는 동안 새 로그가 쌓여도 줄이 밀리지 않음', async () => {
    const day = '2998-01-04';
    const file = path.join(folder, `service_${day}.log`);
    const line = (i) => `${JSON.stringify(row(`${day} 10:${String(i).padStart(2, '0')}:00.000`, { params: `번호=${i}` }))}\n`;
    fs.writeFileSync(file, Array.from({ length: 55 }, (_, i) => line(i)).join(''));
    const { until } = await tserviceLog.search({ ...all, from: day, to: day });
    fs.appendFileSync(file, line(58));
    const { rows, total } = await tserviceLog.search({ ...all, from: day, to: day, page: 2, until });
    assert.deepEqual([total, rows.map(({ params }) => params)], [55, ['번호=4', '번호=3', '번호=2', '번호=1', '번호=0']]);
});

test('보관 기간이 지난 로그 파일만 지움', async () => {
    fs.writeFileSync(path.join(folder, '메모.txt'), '');
    addLog(row('2999-01-01 00:00:00.000'));
    await writeWaiting();
    const names = fs.readdirSync(folder);
    assert.ok(!names.includes('service_2020-01-01.log'));
    assert.ok(names.includes('메모.txt') && names.includes('service_2999-01-01.log'));
});
