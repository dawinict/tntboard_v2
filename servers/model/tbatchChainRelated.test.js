import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import db from '../db/dbconn.js';
import { toSourceDetails } from './tbatchChainRelated.js';

after(() => db.end());

test('collects source names and deduplicated IN/OUT files from related sources', () => {
    const details = toSourceDetails({
        files: [
            { type: 'TS', name: 'job.ts', logId: '101' },
            { type: 'C', name: 'program.cp', logId: '102' },
            { type: 'IN', name: 'input.dat', via: 'job.ts', path: '/data/input.dat' },
            { type: 'IN', name: 'input.dat', via: 'program.cp' },
            { type: 'OUT', name: 'output.dat', via: 'program.cp', path: '/data/output.dat' },
            { type: 'SQL_TEXT', name: 'select 1' },
        ],
    });

    assert.deepEqual(details.sourceNames, ['job.ts', 'program.cp']);
    assert.deepEqual(details.sourceSources, [
        { logId: '101', name: 'job.ts', ext: 'ts' },
        { logId: '102', name: 'program.cp', ext: 'cp' },
    ]);
    assert.deepEqual(details.inFiles, ['input.dat']);
    assert.deepEqual(details.outFiles, ['output.dat']);
    assert.deepEqual(details.filePaths, {
        'input.dat': '/data/input.dat',
        'output.dat': '/data/output.dat',
    });
});
