// 실행: node --test servers/model/sourceSummary.test.js (DB 에 연결하지 않고 가짜 조회로 확인)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSourceSummary } from './sourceSummary.js';

function makeFakeQueries() {
    const fake = { mark: 'A', shCount: 1, delay: 0, countCalls: 0, codes: ['TAA'], isBroken: false };
    fake.findBusinessCodes = async () => fake.codes.map((code) => ({ biz_se_cd: code, biz_se_nm: code, dept_se_nm: null }));
    fake.findBatchCounts = async () => [{ biz_se_cd: 'taa', row_count: 7 }, { biz_se_cd: null, row_count: 3 }];
    fake.findChangeMark = async () => fake.mark;
    fake.findSourceCounts = async () => {
        fake.countCalls += 1;
        const shCount = fake.shCount;
        await new Promise((resolve) => { setTimeout(resolve, fake.delay); });
        if (fake.isBroken) throw new Error('시험용 오류');
        return [{ biz_se_cd: 'TAA', file_ext: 'SH', row_count: shCount }, { biz_se_cd: 'TAA', file_ext: 'sql', row_count: 9 }];
    };
    fake.findFileCounts = async () => [
        { biz_se_cd: 'TAA', ref_type: 'in_file', row_count: 5 }, { biz_se_cd: 'TAA', ref_type: 'out_file', row_count: 2 }
    ];
    return fake;
}

test('대소문자가 달라도 건수를 맞게 넣고, 그대로면 다시 세지 않는다', async () => {
    const fake = makeFakeQueries();
    const findSummary = createSourceSummary(fake);
    const first = await findSummary();
    await findSummary();
    assert.deepEqual(first.rows[0], {
        biz_se_cd: 'TAA', biz_se_nm: 'TAA', dept_se_nm: null,
        sh_count: 1, ts_count: 0, cp_count: 0, sqc_count: 0, jas_count: 7, in_file_count: 5, out_file_count: 2
    });
    assert.equal(first.isOld, false);
    assert.equal(fake.countCalls, 1);
});

test('소스가 바뀌고 금방 셀 수 있으면 새 결과를 준다', async () => {
    const fake = makeFakeQueries();
    const findSummary = createSourceSummary(fake);
    await findSummary();
    Object.assign(fake, { mark: 'B', shCount: 2 });
    const changed = await findSummary();
    assert.equal(changed.rows[0].sh_count, 2);
    assert.equal(changed.isOld, false);
});

test('오래 걸리면 이전 결과를 먼저 주고, 여러 명이 열어도 한 번만 세고, 다 세면 새 결과를 준다', async () => {
    const fake = makeFakeQueries();
    const findSummary = createSourceSummary(fake);
    await findSummary();
    Object.assign(fake, { mark: 'B', shCount: 2, delay: 1200 });
    const startedAt = Date.now();
    const [first, second] = await Promise.all([findSummary(), findSummary()]);
    assert.ok(Date.now() - startedAt < 1000);
    assert.deepEqual([first.rows[0].sh_count, first.isOld, second.isOld], [1, true, true]);
    assert.equal(fake.countCalls, 2);
    await new Promise((resolve) => { setTimeout(resolve, 900); });
    const last = await findSummary();
    assert.deepEqual([last.rows[0].sh_count, last.isOld], [2, false]);
});

test('업무코드가 추가되면 새로 센다', async () => {
    const fake = makeFakeQueries();
    const findSummary = createSourceSummary(fake);
    await findSummary();
    fake.codes = ['TAA', 'TAB'];
    assert.equal((await findSummary()).rows.length, 2);
    assert.equal(fake.countCalls, 2);
});

test('세다가 실패하면 오류를 알리고, 다음에 다시 센다', async () => {
    const fake = makeFakeQueries();
    fake.isBroken = true;
    const findSummary = createSourceSummary(fake);
    await assert.rejects(findSummary(), /시험용 오류/);
    fake.isBroken = false;
    assert.equal((await findSummary()).rows[0].sh_count, 1);
});
