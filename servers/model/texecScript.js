// =============================================================
// texecScript.js — 스크립트 실행 관리 (등록된 도구를 화면에서 실행)
//   exec_script_info   : 실행명령어
//   exec_script_params : 명령어 파라메터 (sort_ord 순서로 표시·바인딩)
//   exec_params_value  : 실행파라메터정보 (업무코드 × 파라메터유형 → 값, 업무코드 NULL = 모든 업무 공통)
//                        script_id 가 있으면 그 스크립트에서만 쓰는 전용 값, NULL 이면 모든 스크립트에서 사용
//   exec_run_hist      : 실행 이력
//
// 파라메터유형이 '$xxx' 이면 공통코드(com_code) parent_cd = 'xxx' 목록으로 확장해
// 항목 수만큼 실행 블록을 만들고, 블록의 나머지 값은 exec_params_value(biz_se_cd = 항목 코드)에서 찾고,
// 없으면 공통 값(biz_se_cd IS NULL)을 씁니다. '$' 파라메터가 없는 스크립트는 공통 값만 씁니다.
// 스크립트 전용 값이 있으면 위의 값보다 먼저 씁니다. (찾는 순서: pickValue)
// 삭제는 del_yn = 'Y' (논리 삭제)
// =============================================================
import path from 'path';
import mondb from '../db/dbconn.js';
import { validateScript, validateParam, validateValue, expandParent } from '../../src/lib/execScriptRules.js';
import { parseCsv } from './tbatchJob.js';

/** 실행파라메터정보 .dat(CSV) 업로드 컬럼 (첫 행 헤더) */
export const VALUE_IMPORT_HEADERS = ['BIZ_SE_CD', 'PARAM_TYPE', 'PARAM_VALUE'];
const MAX_IMPORT_ERRORS = 20;

export function validationError(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    return error;
}

// 항목별 오류: message 는 첫 번째 오류, errors 는 { 항목: 메시지 } (화면이 입력칸 아래에 표시)
function fieldErrors(errors, status = 400) {
    const error = validationError(Object.values(errors)[0], status);
    error.errors = errors;
    return error;
}

function positiveId(value, label) {
    const id = Number(value);
    if (!Number.isInteger(id) || id < 1) throw validationError(`${label}가 올바르지 않습니다.`);
    return id;
}

const optionalId = (value, label) => (value == null || value === '' ? null : positiveId(value, label));

/** 값을 등록할 수 있는 업무코드 = 공통코드 bizDiv (사용중) */
async function bizCodeSet(conn = mondb) {
    const rows = await conn.query(
        `SELECT code_id FROM com_code WHERE parent_cd = 'bizDiv' AND use_yn = 'Y' AND del_yn = 'N'`
    );
    return new Set(rows.map((row) => String(row.code_id).toUpperCase()));
}

/** 블록 없이 실행하는 스크립트('$' 파라메터 없음)의 블록 키 */
export const SINGLE_BLOCK = '-';

/** 오류 문구에 쓸 값의 범위 이름 */
function scopeName({ script_id, biz_se_cd }) {
    const biz = biz_se_cd ? `${biz_se_cd} 업무코드` : '공통';
    return script_id ? `이 스크립트 전용(${biz})` : biz;
}

/** 전용 값을 등록할 스크립트가 있는지 확인 */
async function checkScriptExists(scriptId) {
    if (scriptId === null) return;
    const [script] = await mondb.query(`SELECT id FROM exec_script_info WHERE id = ? AND del_yn = 'N'`, [scriptId]);
    if (!script) throw fieldErrors({ script_id: '적용할 스크립트가 없거나 삭제되었습니다.' });
}

/**
 * 이 스크립트가 쓸 수 있는 값 전부 (script_key = 0 은 모든 스크립트, biz_key = '' 는 모든 업무)
 * 정렬이 곧 우선순위: 스크립트 전용 값이 먼저, 그 안에서 업무별 값이 먼저
 */
async function usableValues(scriptId, bizCodes) {
    if (!bizCodes.length) return [];
    return mondb.query(
        `SELECT script_key, biz_key, param_type, param_value FROM exec_params_value
          WHERE del_yn = 'N' AND script_key IN (0, ?) AND biz_key IN ('', ${bizCodes.map(() => '?').join(', ')})
          ORDER BY script_key DESC, biz_key DESC`,
        [scriptId, ...bizCodes]
    );
}

/** 우선순위대로 정렬된 값에서 이 업무·파라메터유형에 맞는 첫 번째 값 */
const pickValue = (rows, bizCode, type) =>
    rows.find((row) => row.param_type === type && (row.biz_key === bizCode || row.biz_key === ''));

/** 실제로 실행할 파일 (실행경로 + 스크립트명) */
function scriptFile(script) {
    // 실행경로 + 스크립트명 (경로 끝 / 유무와 관계없이)
    let dir = script.path.trim().replace(/\\/g, '/');
    // Windows 서버: Git Bash 형식 /d/... 를 D:/... 로 (Node 의 파일 확인·작업폴더는 /d/ 를 드라이브로 모름)
    if (process.platform === 'win32') dir = dir.replace(/^\/([A-Za-z])(?=\/|$)/, (_, drive) => `${drive.toUpperCase()}:`);
    return path.posix.join(dir, script.shell_nm);
}

const texecScript = {
    // ---------------- 실행명령어 ----------------
    listScripts: async ({ onlyUsed = false } = {}) => mondb.query(`
        SELECT S.id, S.shell_nm, S.path, S.use_yn, S.script_desc, S.reg_dt,
               (SELECT COUNT(*) FROM exec_script_params P WHERE P.parent_id = S.id AND P.del_yn = 'N') AS param_cnt
          FROM exec_script_info S
         WHERE S.del_yn = 'N' ${onlyUsed ? "AND S.use_yn = 'Y'" : ''}
         ORDER BY S.id
    `),

    saveScript: async (input) => {
        const id = optionalId(input?.id, '스크립트 ID');
        const { errors, value } = validateScript(input);
        if (Object.keys(errors).length) throw fieldErrors(errors);

        const dup = await mondb.query(
            `SELECT id FROM exec_script_info WHERE del_yn = 'N' AND shell_nm = ? AND path = ? AND (? IS NULL OR id <> ?) LIMIT 1`,
            [value.shell_nm, value.path, id, id]
        );
        if (dup.length) throw fieldErrors({ shell_nm: `같은 경로에 이미 등록된 스크립트입니다. (ID ${dup[0].id})` }, 409);

        const values = [value.shell_nm, value.path, value.use_yn, value.script_desc];
        if (id === null) {
            const result = await mondb.query(
                'INSERT INTO exec_script_info (shell_nm, path, use_yn, script_desc) VALUES (?, ?, ?, ?)',
                values
            );
            return Number(result.insertId);
        }
        const result = await mondb.query(
            `UPDATE exec_script_info SET shell_nm = ?, path = ?, use_yn = ?, script_desc = ? WHERE id = ? AND del_yn = 'N'`,
            [...values, id]
        );
        if (!result.affectedRows) throw validationError('수정할 스크립트가 없습니다.', 404);
        return id;
    },

    // 스크립트를 지우면 그 파라메터와 전용 값도 함께 삭제 표시 (여러 스크립트가 같이 쓰는 값은 그대로 둠)
    removeScript: async (rawId) => {
        const id = positiveId(rawId, '스크립트 ID');
        const result = await mondb.query(`UPDATE exec_script_info SET del_yn = 'Y' WHERE id = ? AND del_yn = 'N'`, [id]);
        if (!result.affectedRows) throw validationError('삭제할 스크립트가 없거나 이미 삭제되었습니다.', 404);
        await mondb.query(`UPDATE exec_script_params SET del_yn = 'Y' WHERE parent_id = ? AND del_yn = 'N'`, [id]);
        await mondb.query(`UPDATE exec_params_value SET del_yn = 'Y' WHERE script_id = ? AND del_yn = 'N'`, [id]);
        return 1;
    },

    // ---------------- 명령어 파라메터 ----------------
    listParams: async (rawScriptId) => mondb.query(`
        SELECT parent_id, id, type, is_editable, sort_ord, reg_dt
          FROM exec_script_params
         WHERE parent_id = ? AND del_yn = 'N'
         ORDER BY sort_ord, id
    `, [positiveId(rawScriptId, '스크립트 ID')]),

    saveParam: async (input) => {
        const id = optionalId(input?.id, '파라메터 ID');
        const parentId = positiveId(input?.parent_id, '스크립트 ID');
        const { errors, value } = validateParam(input);
        if (Object.keys(errors).length) throw fieldErrors(errors);

        const [script] = await mondb.query(`SELECT id FROM exec_script_info WHERE id = ? AND del_yn = 'N'`, [parentId]);
        if (!script) throw validationError('파라메터를 등록할 스크립트가 없습니다.', 404);

        // 같은 스크립트 안의 다른 파라메터와 비교
        const others = await mondb.query(
            `SELECT id, type, sort_ord FROM exec_script_params WHERE parent_id = ? AND del_yn = 'N' AND (? IS NULL OR id <> ?)`,
            [parentId, id, id]
        );
        const dupErrors = {};
        const sameType = others.find((row) => row.type.toLowerCase() === value.type.toLowerCase());
        if (sameType) dupErrors.type = `이 스크립트에 이미 있는 파라메터유형입니다. (ID ${sameType.id})`;
        const sameOrd = others.find((row) => Number(row.sort_ord) === value.sort_ord);
        if (sameOrd) dupErrors.sort_ord = `순서 ${value.sort_ord} 은(는) 이미 ${sameOrd.type} 이(가) 쓰고 있습니다.`;
        const otherExpand = others.find((row) => expandParent(row.type));
        if (!dupErrors.type && expandParent(value.type) && otherExpand) {
            dupErrors.type = `$ 파라메터는 스크립트당 1개만 쓸 수 있습니다. (이미 ${otherExpand.type})`;
        }
        if (Object.keys(dupErrors).length) throw fieldErrors(dupErrors, 409);

        // '$xxx' 는 공통코드에 xxx 목록이 있어야 함
        const parent = expandParent(value.type);
        if (parent) {
            const [codes] = await mondb.query(
                `SELECT COUNT(*) AS cnt FROM com_code WHERE parent_cd = ? AND use_yn = 'Y' AND del_yn = 'N'`,
                [parent]
            );
            if (!Number(codes?.cnt)) throw fieldErrors({ type: `공통코드에 부모코드 '${parent}' 인 항목이 없습니다.` });
        }

        const values = [value.type, value.is_editable, value.sort_ord];
        if (id === null) {
            const result = await mondb.query(
                'INSERT INTO exec_script_params (parent_id, type, is_editable, sort_ord) VALUES (?, ?, ?, ?)',
                [parentId, ...values]
            );
            return Number(result.insertId);
        }
        const result = await mondb.query(
            `UPDATE exec_script_params SET type = ?, is_editable = ?, sort_ord = ? WHERE id = ? AND parent_id = ? AND del_yn = 'N'`,
            [...values, id, parentId]
        );
        if (!result.affectedRows) throw validationError('수정할 파라메터가 없습니다.', 404);
        return id;
    },

    removeParam: async (rawId) => {
        const id = positiveId(rawId, '파라메터 ID');
        const result = await mondb.query(`UPDATE exec_script_params SET del_yn = 'Y' WHERE id = ? AND del_yn = 'N'`, [id]);
        if (!result.affectedRows) throw validationError('삭제할 파라메터가 없거나 이미 삭제되었습니다.', 404);
        return 1;
    },

    // ---------------- 실행파라메터정보 ----------------
    listValues: async ({ paramType = '', bizSeCd = '' } = {}) => {
        const conds = [`V.del_yn = 'N'`];
        const params = [];
        if (paramType) { conds.push('V.param_type = ?'); params.push(paramType); }
        if (bizSeCd === '공통') conds.push('V.biz_se_cd IS NULL');
        else if (bizSeCd) { conds.push('V.biz_se_cd LIKE ?'); params.push(`%${bizSeCd}%`); }
        return mondb.query(`
            SELECT V.id, V.script_id, S.shell_nm, V.biz_se_cd, V.param_type, V.param_value, V.reg_dt
              FROM exec_params_value V
              LEFT JOIN exec_script_info S ON S.id = V.script_id
             WHERE ${conds.join(' AND ')}
             ORDER BY V.param_type, V.script_key, V.biz_se_cd
             LIMIT 2000
        `, params);
    },

    // 값 등록 화면의 선택 목록: 파라메터에 쓰인 유형('$' 제외) + 업무코드(공통코드 bizDiv)
    valueOptions: async () => {
        const types = await mondb.query(`
            SELECT DISTINCT type FROM exec_script_params
             WHERE del_yn = 'N' AND type NOT LIKE '$%'
             ORDER BY type
        `);
        const bizCodes = await mondb.query(`
            SELECT code_id, code_nm FROM com_code
             WHERE parent_cd = 'bizDiv' AND use_yn = 'Y' AND del_yn = 'N'
             ORDER BY sort_no, code_id
        `);
        return { types: types.map((row) => row.type), bizCodes };
    },

    /**
     * 값 등록(id 없음) / 수정(id 있음). 업무코드를 비우면 공통 값, 스크립트를 비우면 모든 스크립트에서 사용
     * (스크립트, 업무코드, 파라메터유형) 은 1건만 — 삭제 표시된 같은 키가 있으면 그 행을 되살려 씀
     */
    saveValue: async (input) => {
        const id = optionalId(input?.id, '값 ID');
        const { errors, value } = validateValue(input);
        if (Object.keys(errors).length) throw fieldErrors(errors);
        if (value.biz_se_cd && !(await bizCodeSet()).has(value.biz_se_cd)) {
            throw fieldErrors({ biz_se_cd: `공통코드(bizDiv)에 없는 업무코드입니다: ${value.biz_se_cd}` });
        }
        await checkScriptExists(value.script_id);

        if (id !== null) {
            const [current] = await mondb.query(`SELECT id FROM exec_params_value WHERE id = ? AND del_yn = 'N'`, [id]);
            if (!current) throw validationError('수정할 값이 없습니다.', 404);
        }
        // <=> : NULL 끼리도 같다고 비교
        const [same] = await mondb.query(
            'SELECT id, del_yn FROM exec_params_value WHERE script_id <=> ? AND biz_se_cd <=> ? AND param_type = ? AND (? IS NULL OR id <> ?)',
            [value.script_id, value.biz_se_cd, value.param_type, id, id]
        );
        if (same && same.del_yn === 'N') {
            throw fieldErrors({ param_type: `${scopeName(value)}에 ${value.param_type} 값이 이미 등록되어 있습니다.` }, 409);
        }

        if (id === null && !same) {
            const result = await mondb.query(
                'INSERT INTO exec_params_value (script_id, biz_se_cd, param_type, param_value) VALUES (?, ?, ?, ?)',
                [value.script_id, value.biz_se_cd, value.param_type, value.param_value]
            );
            return Number(result.insertId);
        }
        const targetId = same ? Number(same.id) : id;
        await mondb.query(
            `UPDATE exec_params_value SET script_id = ?, biz_se_cd = ?, param_type = ?, param_value = ?, del_yn = 'N' WHERE id = ?`,
            [value.script_id, value.biz_se_cd, value.param_type, value.param_value, targetId]
        );
        if (id !== null && targetId !== id) {
            await mondb.query(`UPDATE exec_params_value SET del_yn = 'Y' WHERE id = ?`, [id]);
        }
        return targetId;
    },

    // 여러 건 삭제: { ids: [값 ID, ...] }
    removeValues: async (input) => {
        const ids = Array.isArray(input?.ids) ? input.ids : [];
        if (!ids.length) throw validationError('삭제할 항목을 선택해 주세요.');
        if (ids.length > 2000 || !ids.every((id) => Number.isInteger(id) && id > 0)) {
            throw validationError('삭제할 항목이 올바르지 않습니다.');
        }
        const result = await mondb.query(
            `UPDATE exec_params_value SET del_yn = 'Y' WHERE del_yn = 'N' AND id IN (${ids.map(() => '?').join(', ')})`,
            ids
        );
        if (!result.affectedRows) throw validationError('삭제할 값이 없거나 이미 삭제되었습니다.', 404);
        return Number(result.affectedRows);
    },

    /**
     * .dat(CSV) 업로드: 첫 행 BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE (BIZ_SE_CD 를 비우면 공통 값)
     * 모든 스크립트에서 쓰는 값만 다룸 (스크립트 전용 값은 바꾸지 않음)
     * 모든 행이 정상일 때만 한 번에 반영 (오류가 하나라도 있으면 아무것도 저장 안 함)
     * 이미 있는 (업무코드, 파라메터유형) 은 값을 덮어씀 (삭제 표시된 행은 되살림)
     * @returns {{ total: number, inserted: number, updated: number, unchanged: number }}
     */
    importValues: async (csvText) => {
        if (typeof csvText !== 'string' || !csvText.trim()) throw validationError('업로드한 파일 내용이 없습니다.');
        let rows;
        try {
            rows = parseCsv(csvText.replace(/^\uFEFF/, ''));
        } catch (error) {
            throw validationError(error.message);
        }
        const headers = rows.shift()?.map((h) => h.trim().toUpperCase()) ?? [];
        if (headers.length !== VALUE_IMPORT_HEADERS.length || headers.some((h, i) => h !== VALUE_IMPORT_HEADERS[i])) {
            throw validationError(`첫 행은 다음 컬럼 순서여야 합니다: ${VALUE_IMPORT_HEADERS.join(',')}`);
        }
        if (!rows.length) throw validationError('등록할 데이터 행이 없습니다.');

        // 모든 행을 검사해 오류를 모아서 알려 줌 (행 번호 = 파일의 줄 번호, 헤더가 1행)
        const problems = [];
        const seen = new Map();
        const values = [];
        const bizCodes = await bizCodeSet();
        rows.forEach((row, index) => {
            const line = index + 2;
            if (row.length !== VALUE_IMPORT_HEADERS.length) {
                problems.push(`${line}행: 컬럼이 ${row.length}개입니다. (${VALUE_IMPORT_HEADERS.length}개여야 함, 값에 쉼표가 있으면 "..." 로 감싸 주세요)`);
                return;
            }
            const { errors, value } = validateValue({ biz_se_cd: row[0], param_type: row[1], param_value: row[2] });
            if (value.biz_se_cd && !errors.biz_se_cd && !bizCodes.has(value.biz_se_cd)) {
                errors.biz_se_cd = `공통코드(bizDiv)에 없는 업무코드입니다: ${value.biz_se_cd}`;
            }
            if (Object.keys(errors).length) {
                problems.push(`${line}행: ${Object.values(errors).join(' / ')}`);
                return;
            }
            const key = `${value.biz_se_cd ?? ''}\u0000${value.param_type.toLowerCase()}`; // DB 와 같이 대소문자 구분 안 함
            if (seen.has(key)) {
                problems.push(`${line}행: ${value.biz_se_cd ?? '공통'} · ${value.param_type} 이(가) ${seen.get(key)}행과 중복됩니다.`);
                return;
            }
            seen.set(key, line);
            values.push(value);
        });
        if (problems.length) {
            const more = problems.length > MAX_IMPORT_ERRORS ? `\n… 외 ${problems.length - MAX_IMPORT_ERRORS}건` : '';
            const error = validationError(`파일에 오류가 ${problems.length}건 있어 등록하지 않았습니다.\n${problems.slice(0, MAX_IMPORT_ERRORS).join('\n')}${more}`);
            error.errors = { rows: problems.slice(0, 200) };
            throw error;
        }

        const connection = await mondb.getConnection();
        const counts = { total: values.length, inserted: 0, updated: 0, unchanged: 0 };
        try {
            await connection.beginTransaction();
            // 기존 행 (삭제 표시 포함) → 신규 / 변경 / 같은 값 구분
            const existing = new Map();
            const fileBizCodes = [...new Set(values.map((v) => v.biz_se_cd ?? ''))];
            for (let i = 0; i < fileBizCodes.length; i += 500) {
                const chunk = fileBizCodes.slice(i, i + 500);
                const rows = await connection.query(
                    `SELECT id, biz_key, param_type, param_value, del_yn FROM exec_params_value
                      WHERE script_key = 0 AND biz_key IN (${chunk.map(() => '?').join(', ')}) FOR UPDATE`,
                    chunk
                );
                for (const row of rows) existing.set(`${row.biz_key.toUpperCase()}\u0000${row.param_type.toLowerCase()}`, row);
            }
            for (const value of values) {
                const old = existing.get(`${value.biz_se_cd ?? ''}\u0000${value.param_type.toLowerCase()}`);
                if (!old) {
                    await connection.query(
                        'INSERT INTO exec_params_value (biz_se_cd, param_type, param_value) VALUES (?, ?, ?)',
                        [value.biz_se_cd, value.param_type, value.param_value]
                    );
                    counts.inserted += 1;
                } else if (old.del_yn === 'N' && old.param_value === value.param_value) {
                    counts.unchanged += 1;
                } else {
                    await connection.query(
                        `UPDATE exec_params_value SET param_value = ?, del_yn = 'N' WHERE id = ?`,
                        [value.param_value, old.id]
                    );
                    counts.updated += 1;
                }
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
        return counts;
    },

    // ---------------- 실행 화면 ----------------
    /**
     * 실행 블록 구성
     * @returns {{ script, blocks: { key, label, params: { id, type, sortOrd, editable, value, common, only, missing, expand }[] }[] }}
     */
    buildBlocks: async (rawScriptId) => {
        const scriptId = positiveId(rawScriptId, '스크립트 ID');
        const [script] = await mondb.query(
            `SELECT id, shell_nm, path, script_desc FROM exec_script_info WHERE id = ? AND del_yn = 'N' AND use_yn = 'Y'`,
            [scriptId]
        );
        if (!script) throw validationError('실행할 수 있는 스크립트가 아닙니다. (삭제되었거나 사용 안 함)', 404);

        const params = await texecScript.listParams(scriptId);
        const expandParams = params.filter((p) => expandParent(p.type));
        if (expandParams.length > 1) {
            throw validationError(`$ 파라메터가 ${expandParams.length}개입니다. 스크립트당 1개만 쓸 수 있습니다.`, 409);
        }

        let groups = [{ code_id: SINGLE_BLOCK, code_nm: '' }];
        if (expandParams.length) {
            const parent = expandParent(expandParams[0].type);
            groups = await mondb.query(`
                SELECT code_id, code_nm FROM com_code
                 WHERE parent_cd = ? AND use_yn = 'Y' AND del_yn = 'N'
                 ORDER BY sort_no, code_id
            `, [parent]);
        }

        const usable = await usableValues(scriptId, groups.map((g) => g.code_id));

        const blocks = groups.map((group) => ({
            key: group.code_id,
            label: group.code_nm,
            params: params.map((p) => {
                const expand = Boolean(expandParent(p.type));
                const found = expand ? undefined : pickValue(usable, group.code_id, p.type);
                const value = expand ? group.code_id : found?.param_value ?? '';
                return {
                    id: Number(p.id),
                    type: p.type,
                    sortOrd: Number(p.sort_ord),
                    editable: p.is_editable === 'Y',
                    expand,
                    value,
                    common: found?.biz_key === '',        // 공통 값을 쓰는 중
                    only: Number(found?.script_key) > 0,  // 이 스크립트 전용 값을 쓰는 중
                    missing: !expand && value === '',
                };
            }),
        }));
        return { script: { ...script, id: Number(script.id), file: scriptFile(script) }, blocks };
    },

    // ---------------- 실행 이력 ----------------
    listRuns: async ({ scriptId = null, limit = 100 } = {}) => mondb.query(`
        SELECT run_id, script_id, shell_nm, block_key, command, status, exit_code, run_user, start_dt, end_dt
          FROM exec_run_hist
         ${scriptId ? 'WHERE script_id = ?' : ''}
         ORDER BY run_id DESC
         LIMIT ?
    `, scriptId ? [scriptId, limit] : [limit]),

    getRun: async (rawRunId) => {
        const [row] = await mondb.query(
            `SELECT run_id, script_id, shell_nm, block_key, command, status, exit_code, output, run_user, start_dt, end_dt
               FROM exec_run_hist WHERE run_id = ?`,
            [positiveId(rawRunId, '실행 ID')]
        );
        if (!row) throw validationError('실행 이력이 없습니다.', 404);
        return row;
    },
};

export default texecScript;
