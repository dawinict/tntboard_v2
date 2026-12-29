import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import db from '../db/dbconn.js';
import { toCallKeys } from './tbatchInOutSearch.js';

after(() => db.end());

test('파일명에서 부르는 쪽이 적었을 수 있는 이름을 모두 만든다', () => {
    assert.deepEqual(toCallKeys('TSP-JOB_A_91001.ts'), ['TSP-JOB_A_91001.ts', 'TSP-JOB_A_91001', 'TSP-JOB', 'TSP-JOB_A']);
    assert.deepEqual(toCallKeys('load.sql'), ['load.sql', 'load']);
});
