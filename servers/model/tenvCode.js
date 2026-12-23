import mondb from '../db/dbconn.js';
import { validateEnvCode, parseEnvCode } from '../../src/lib/envCodeRules.js';

// env_code : 환경변수 코드 ($$[XXX]/... 형식 경로 변수 → 실제 경로)
// env_code 컬럼은 code 앞부분 "$$[...]" 에서 DB 가 자동 생성(GENERATED)하므로 직접 저장하지 않음

// 정렬 키 → ORDER BY 절 (화면에서 받은 값은 이 목록으로만 바꿔 씀)
const ORDER_BY = {
    id: 'id',
    env: 'env_code, code',
    code: 'code',
    biz: 'biz_se_cd, code',
    path: 'code_name',
};

function validationError(message, status = 400) {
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

const tenvCode = {
    /**
     * 목록 (조건·정렬·페이징)
     * @returns {{ total: number, page: number, size: number, rows: object[] }}
     */
    findPage: async ({ code = '', bizSeCd = '', envCode = '', sort = 'id', dir = 'desc', page = 1, size = 10 }) => {
        const conds = [];
        const params = [];
        if (code) { conds.push('(code LIKE ? OR code_name LIKE ?)'); params.push(`%${code}%`, `%${code}%`); }
        if (bizSeCd) { conds.push('biz_se_cd LIKE ?'); params.push(`%${bizSeCd}%`); }
        if (envCode) { conds.push('env_code = ?'); params.push(envCode); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const orderBy = (ORDER_BY[sort] ?? ORDER_BY.env)
            .split(', ')
            .map((col) => `${col} ${dir === 'desc' ? 'DESC' : 'ASC'}`)
            .join(', ');

        const [counts] = await mondb.query(`SELECT COUNT(*) AS total FROM env_code ${where}`, params);
        const rows = await mondb.query(`
            SELECT id, biz_se_cd, code, code_name, env_code, env_name, group_code, option_value1
              FROM env_code
              ${where}
             ORDER BY ${orderBy}, id
             LIMIT ? OFFSET ?
        `, [...params, size, (page - 1) * size]);

        return { total: Number(counts?.total ?? 0), page, size, rows };
    },

    // 조회 조건 "환경변수" 선택 목록
    envList: async () => mondb.query(`
        SELECT env_code, COUNT(*) AS cnt
          FROM env_code
         GROUP BY env_code
         ORDER BY env_code
    `),

    save: async (input) => {
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            throw validationError('저장할 환경변수 코드 정보가 올바르지 않습니다.');
        }
        const id = input.id == null || input.id === '' ? null : Number(input.id);
        if (id !== null && (!Number.isInteger(id) || id < 1)) {
            throw validationError('ID 가 올바르지 않습니다.');
        }

        // 형식 검증 (화면과 같은 규칙: src/lib/envCodeRules.js)
        const { errors, value } = validateEnvCode(input);
        if (Object.keys(errors).length) throw fieldErrors(errors);
        const { group_code: groupCode, biz_se_cd: bizSeCd, code, code_name: codeName, env_name: envName, option_value1: optionValue1 } = value;

        // DB 와 맞춰 보는 검증
        const dup = await mondb.query(
            'SELECT id FROM env_code WHERE code = ? AND (? IS NULL OR id <> ?) LIMIT 1',
            [code, id, id]
        );
        if (dup.length) {
            throw fieldErrors({ code: `이미 등록된 원본코드입니다. (ID ${dup[0].id})` }, 409);
        }
        // 같은 환경변수는 환경경로가 하나여야 함 (fn_env_path 가 환경변수 → 환경경로로 바꿀 때 기준)
        const env = parseEnvCode(code).env;
        const other = await mondb.query(
            'SELECT env_name, COUNT(*) AS cnt FROM env_code WHERE env_code = ? AND env_name <> ? AND (? IS NULL OR id <> ?) GROUP BY env_name LIMIT 1',
            [env, envName, id, id]
        );
        if (other.length) {
            throw fieldErrors({
                env_name: `${env} 의 환경경로는 '${other[0].env_name}' 로 이미 ${other[0].cnt}건 등록되어 있습니다. 같은 환경변수는 환경경로가 같아야 합니다.`,
            }, 409);
        }

        const values = [bizSeCd, code, codeName, envName, groupCode, optionValue1];
        if (id === null) {
            const result = await mondb.query(`
                INSERT INTO env_code (biz_se_cd, code, code_name, env_name, group_code, option_value1)
                VALUES (?, ?, ?, ?, ?, ?)
            `, values);
            return Number(result.insertId);
        }

        const result = await mondb.query(`
            UPDATE env_code
               SET biz_se_cd = ?, code = ?, code_name = ?, env_name = ?, group_code = ?, option_value1 = ?
             WHERE id = ?
        `, [...values, id]);
        if (!result.affectedRows) {
            throw validationError('수정할 환경변수 코드가 없습니다.', 404);
        }
        return id;
    },

    // 여러 건 삭제: { ids: [1, 2, ...] } → 삭제된 건수
    removeMany: async (input) => {
        const ids = Array.isArray(input?.ids) ? input.ids.map(Number) : [];
        if (!ids.length) {
            throw validationError('삭제할 항목을 선택해 주세요.');
        }
        if (ids.length > 500 || !ids.every((id) => Number.isInteger(id) && id > 0)) {
            throw validationError('삭제할 ID 가 올바르지 않습니다.');
        }
        const result = await mondb.query(
            `DELETE FROM env_code WHERE id IN (${ids.map(() => '?').join(', ')})`,
            ids
        );
        if (!result.affectedRows) {
            throw validationError('삭제할 환경변수 코드가 없거나 이미 삭제되었습니다.', 404);
        }
        return Number(result.affectedRows);
    }
};

export default tenvCode;
