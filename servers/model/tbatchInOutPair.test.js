import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import db from '../db/dbconn.js';
import { isFileMatch, isJobMatch, toPair } from './tbatchInOutPair.js';

after(() => db.end());

const ALL = { connection: 'all', deptCd: '', bizCd: '', jobName: '', sourceName: '', inFile: '', outFile: '' };
const detail = (inFiles, outFiles) => ({ sourceNames: ['main.ts'], inFiles, outFiles, filePaths: {} });
const files = new Map([
    ['a.sh', detail(['x.dat'], ['y.dat'])],
    ['b.sh', detail([' Y.dat'], ['x.dat'])],
    ['c.sh', detail(['z.dat'], [])],
]);
const step = (stepSeq, jobId) => ({ chainId: 'C1', stepSeq, jobId, jobName: null, deptSeCd: 'D01', bizSeCd: 'B01' });

test('앞 Job 과 다음 Job 의 같은 파일을 양쪽 방향으로 찾는다', () => {
    const pair = toPair(step(1, 'A.sh'), step(2, 'b.sh'), files);
    assert.deepEqual(pair.sharedFiles, ['y.dat']);
    assert.deepEqual(pair.reverseSharedFiles, ['x.dat']);
});

test('소스명을 누르면 열 소스 정보를 함께 돌려준다', () => {
    const source = { logId: '101', name: 'main.ts', ext: 'ts' };
    const pair = toPair(step(1, 'a.sh'), step(2, 'b.sh'), new Map([
        ['a.sh', { ...detail([], []), sourceSources: [source] }],
        ['b.sh', detail([], [])],
    ]));
    assert.deepEqual(pair.left.sourceSources, [source]);
    assert.deepEqual(pair.right.sourceSources, []);
});

test('연결상태로 거른다', () => {
    const connected = toPair(step(1, 'a.sh'), step(2, 'b.sh'), files);
    const last = toPair(step(1, 'a.sh'), null, files);
    assert.equal(isFileMatch(connected, { ...ALL, connection: 'connected' }), true);
    assert.equal(isFileMatch(last, { ...ALL, connection: 'connected' }), false);
    assert.equal(isFileMatch(last, { ...ALL, connection: 'unconnected' }), true);
});

test('앞이나 다음 Job 중 하나가 맞으면 보여준다', () => {
    const pair = toPair(step(1, 'b.sh'), step(2, 'c.sh'), files);
    assert.equal(isFileMatch(pair, { ...ALL, inFile: 'Z.DAT', sourceName: 'main' }), true);
    assert.equal(isFileMatch(pair, { ...ALL, outFile: 'z.dat' }), false);
    assert.equal(isJobMatch([step(1, 'b.sh'), step(2, 'c.sh')], { ...ALL, jobName: 'C.sh', deptCd: 'd01' }), true);
    assert.equal(isJobMatch([step(1, 'b.sh')], { ...ALL, bizCd: 'B02' }), false);
});
