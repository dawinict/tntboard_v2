// =============================================================
// execRunner.js — 등록된 스크립트 실행 + 출력 실시간 전달
//
//   start()  : 블록 값을 서버에서 다시 만들고(화면 값은 수정가능 파라메터만 받음) 검증 → bash 로 실행
//              셸 문자열을 조립하지 않고 인자 배열로 넘김 (명령어 끼워넣기 방지)
//   subscribe(): 실행 중 출력을 받아 봄 (지금까지 출력 + 이후 출력, 끝나면 종료 코드)
//
//   - 같은 스크립트 · 같은 인자가 실행 중이면 거절 (409)
//   - 출력은 메모리·이력에 앞부분 최대 1MB 만 보관 (실시간 전달은 전부)
//   - 실행 셸: 환경변수 EXEC_SHELL (기본 bash)
// =============================================================
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { StringDecoder } from 'string_decoder';
import mondb from '../db/dbconn.js';
import texecScript, { validationError } from './texecScript.js';
import { validateArg } from '../../src/lib/execScriptRules.js';

const SHELL = process.env.EXEC_SHELL || 'bash';
const MAX_OUTPUT = 1024 * 1024;          // 보관할 출력 최대 크기
const KEEP_FINISHED_MS = 10 * 60 * 1000; // 끝난 실행을 메모리에 남겨 두는 시간 (팝업이 늦게 붙어도 볼 수 있게)

/** runId → { runId, key, output, truncated, done, status, exitCode, listeners:Set } */
const runs = new Map();
/** 실행 중인 (스크립트 + 인자) 키 → runId */
const activeKeys = new Map();

function scriptFile(script) {
    // 실행경로 + 스크립트명 (경로 끝 / 유무와 관계없이)
    let dir = script.path.trim().replace(/\\/g, '/');
    // Windows 서버: Git Bash 형식 /d/... 를 D:/... 로 (Node 의 파일 확인·작업폴더는 /d/ 를 드라이브로 모름)
    if (process.platform === 'win32') dir = dir.replace(/^\/([A-Za-z])(?=\/|$)/, (_, drive) => `${drive.toUpperCase()}:`);
    return path.posix.join(dir, script.shell_nm);
}

function emit(run, event) {
    for (const listener of run.listeners) {
        try { listener(event); } catch { /* 끊어진 연결은 무시 */ }
    }
}

function append(run, chunk) {
    if (!chunk) return;
    if (run.output.length < MAX_OUTPUT) {
        run.output += chunk.slice(0, MAX_OUTPUT - run.output.length);
        if (run.output.length >= MAX_OUTPUT) run.truncated = true;
    }
    emit(run, { type: 'out', data: chunk });
}

async function finish(run, exitCode, extra = '') {
    if (run.done) return;
    if (extra) append(run, extra);
    run.done = true;
    run.exitCode = exitCode;
    run.status = exitCode === 0 ? 'SUCCESS' : 'FAIL';
    activeKeys.delete(run.key);
    emit(run, { type: 'end', status: run.status, exitCode });
    run.listeners.clear();
    setTimeout(() => runs.delete(run.runId), KEEP_FINISHED_MS).unref();

    const output = run.truncated ? `${run.output}\n... (출력이 1MB 를 넘어 이후 내용은 저장하지 않았습니다)` : run.output;
    try {
        await mondb.query(
            'UPDATE exec_run_hist SET status = ?, exit_code = ?, output = ?, end_dt = NOW() WHERE run_id = ?',
            [run.status, exitCode, output, run.runId]
        );
    } catch (error) {
        console.error('실행 이력 저장 실패', run.runId, error);
    }
}

const execRunner = {
    /**
     * @param {{ scriptId: number, blockKey: string, values?: Record<string, string>, user?: string }} input
     *        values: { 파라메터ID: 화면에서 고친 값 } (수정가능 파라메터만 반영)
     * @returns {Promise<{ runId: number, command: string }>}
     */
    start: async (input) => {
        const { script, blocks } = await texecScript.buildBlocks(input?.scriptId);
        const blockKey = String(input?.blockKey ?? '');
        const block = blocks.find((b) => b.key === blockKey);
        if (!block) throw validationError(`실행 블록 '${blockKey}' 이(가) 없습니다.`, 404);

        const edited = input?.values && typeof input.values === 'object' ? input.values : {};
        const errors = {};
        const args = block.params.map((param) => {
            let value = param.value;
            if (param.editable && Object.prototype.hasOwnProperty.call(edited, String(param.id))) {
                const checked = validateArg(edited[param.id], param.type);
                if (checked.error) errors[param.id] = checked.error;
                value = checked.value;
            } else if (param.missing) {
                errors[param.id] = `${blockKey} 업무코드에 ${param.type} 값이 등록되어 있지 않습니다.`;
            }
            return value;
        });
        if (Object.keys(errors).length) {
            const error = validationError(Object.values(errors)[0]);
            error.errors = errors;
            throw error;
        }

        const file = scriptFile(script);
        if (!fs.existsSync(file)) throw validationError(`스크립트 파일이 서버에 없습니다: ${file}`, 404);

        const key = `${script.id}\u0000${args.join('\u0000')}`;
        if (activeKeys.has(key)) {
            throw validationError(`같은 인자로 이미 실행 중입니다. (실행 ID ${activeKeys.get(key)})`, 409);
        }

        const command = [file, ...args.map((a) => `"${a}"`)].join(' ');
        const user = String(input?.user ?? '').trim().slice(0, 50) || 'unknown';
        const result = await mondb.query(
            `INSERT INTO exec_run_hist (script_id, shell_nm, block_key, command, status, run_user) VALUES (?, ?, ?, ?, 'RUNNING', ?)`,
            [script.id, script.shell_nm, blockKey, command.slice(0, 4000), user]
        );
        const runId = Number(result.insertId);

        // 중복 확인과 등록 사이에 다른 요청이 끼어든 경우
        if (activeKeys.has(key)) {
            await mondb.query(`UPDATE exec_run_hist SET status = 'FAIL', exit_code = -1, output = '중복 실행으로 취소', end_dt = NOW() WHERE run_id = ?`, [runId]);
            throw validationError(`같은 인자로 이미 실행 중입니다. (실행 ID ${activeKeys.get(key)})`, 409);
        }

        const run = { runId, key, output: '', truncated: false, done: false, status: 'RUNNING', exitCode: null, listeners: new Set() };
        runs.set(runId, run);
        activeKeys.set(key, runId);

        let child;
        try {
            child = spawn(SHELL, [file, ...args], { cwd: path.posix.dirname(file), shell: false, windowsHide: true });
        } catch (error) {
            await finish(run, -1, `실행하지 못했습니다: ${error.message}\n`);
            return { runId, command };
        }
        const outDecoder = new StringDecoder('utf8');
        const errDecoder = new StringDecoder('utf8');
        child.stdout.on('data', (data) => append(run, outDecoder.write(data)));
        child.stderr.on('data', (data) => append(run, errDecoder.write(data)));
        child.on('error', (error) => finish(run, -1, `\n실행 오류: ${error.message}\n`));
        child.on('close', (code, signal) => {
            append(run, outDecoder.end() + errDecoder.end());
            finish(run, code ?? -1, signal ? `\n신호로 종료됨: ${signal}\n` : '');
        });

        return { runId, command };
    },

    /**
     * 실행 출력 구독. 지금까지의 출력을 먼저 보내고, 이후 출력과 종료를 전달
     * @returns {() => void} 구독 해제 함수 (메모리에 없는 실행이면 null)
     */
    subscribe: (runId, listener) => {
        const run = runs.get(Number(runId));
        if (!run) return null;
        if (run.output) listener({ type: 'out', data: run.output });
        if (run.done) {
            listener({ type: 'end', status: run.status, exitCode: run.exitCode });
            return () => {};
        }
        run.listeners.add(listener);
        return () => run.listeners.delete(listener);
    },
};

export default execRunner;
