import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import db from '../db/dbconn.js';
import { buildAdjacentPairs } from './tbatchChainFlow.js';

after(() => db.end());

const rows = [{
    chainId: 'chain-1',
    steps: [
        { stepSeq: 1, jobId: 'job-1.sh', bizCd: 'TAA', inFiles: ['in-1.dat'], outFiles: ['out-1.dat'] },
        { stepSeq: 2, jobId: 'job-2.sh', bizCd: 'TAA', inFiles: ['unmatched.dat'], outFiles: ['out-2.dat'] },
        { stepSeq: 3, jobId: 'job-3.sh', bizCd: 'TAA', inFiles: ['out-2.dat'], outFiles: [] },
    ],
}];

function buildPairs(filters = {}) {
    return buildAdjacentPairs(rows, new Map(), new Map(), new Map(), filters);
}

test('includes adjacent jobs without matching files and the final standalone job', () => {
    const pairs = buildPairs();

    assert.equal(pairs.length, 3);
    assert.deepEqual(pairs.map((pair) => pair.sharedFiles), [[], ['out-2.dat'], []]);
    assert.equal(pairs[0].right.jobId, 'job-2.sh');
    assert.equal(pairs[2].left.jobId, 'job-3.sh');
    assert.equal(pairs[2].right, null);
});

test('filters rows by connected and unconnected status', () => {
    const connectedPairs = buildPairs({ connectionStatus: 'connected' });
    const unconnectedPairs = buildPairs({ connectionStatus: 'unconnected' });

    assert.equal(connectedPairs.length, 1);
    assert.deepEqual(connectedPairs[0].sharedFiles, ['out-2.dat']);
    assert.equal(unconnectedPairs.length, 1);
    assert.deepEqual(unconnectedPairs.map((pair) => pair.sharedFiles), [[]]);
    assert.ok(unconnectedPairs[0].left.inFiles.length > 0);
    assert.ok(unconnectedPairs[0].left.outFiles.length > 0);
});

test('matches the next job OUT files against the previous job IN files', () => {
    const reverseRows = [{
        chainId: 'chain-reverse',
        steps: [
            { stepSeq: 1, jobId: 'job-a.sh', bizCd: 'TAA', inFiles: ['reverse.dat'], outFiles: ['forward.dat'] },
            { stepSeq: 2, jobId: 'job-b.sh', bizCd: 'TAA', inFiles: ['forward.dat'], outFiles: ['reverse.dat'] },
        ],
    }];
    const pairs = buildAdjacentPairs(reverseRows, new Map(), new Map(), new Map(), { connectionStatus: 'connected' });

    assert.equal(pairs.length, 1);
    assert.deepEqual(pairs[0].sharedFiles, ['forward.dat']);
    assert.deepEqual(pairs[0].reverseSharedFiles, ['reverse.dat']);
});
