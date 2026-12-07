import mondb from '../db/dbconn.js';

function validationError(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function requiredText(value, field, maxLength) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
        throw validationError(`${field}을(를) 확인해 주세요. (최대 ${maxLength}자)`);
    }
    return value.trim();
}

const tcomCode = {
    list: async () => mondb.query(`
        SELECT parent_cd, code_id, code_nm, sort_no,
               option_value1, option_value2, option_value3, use_yn,
               del_yn, reg_dt, mod_dt
          FROM com_code
         WHERE del_yn = 'N'
         ORDER BY parent_cd, sort_no, code_id
    `),

    save: async (input) => {
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            throw validationError('저장할 코드 정보가 올바르지 않습니다.');
        }

        const parentCd = input.parent_cd === 'mst'
            ? 'mst'
            : requiredText(input.parent_cd, '부모 코드', 50);
        const codeId = requiredText(input.code_id, '코드 ID', 50);
        const codeNm = requiredText(input.code_nm, '코드명', 100);
        const sortNo = Number(input.sort_no);
        const useYn = input.use_yn;
        const optionValues = ['option_value1', 'option_value2', 'option_value3'].map((key) => {
            const value = input[key];
            if (value == null || value === '') return null;
            if (typeof value !== 'string' || value.length > 255) {
                throw validationError(`${key}은(는) 255자 이내로 입력해 주세요.`);
            }
            return value;
        });

        if (codeId === 'mst') {
            throw validationError('mst는 최상위 부모 코드 예약값이므로 코드 ID로 사용할 수 없습니다.');
        }
        if (!Number.isInteger(sortNo)) {
            throw validationError('정렬 순서는 정수로 입력해 주세요.');
        }
        if (useYn !== 'Y' && useYn !== 'N') {
            throw validationError('사용 여부는 Y 또는 N이어야 합니다.');
        }

        const existing = await mondb.query(
            'SELECT code_id FROM com_code WHERE parent_cd = ? AND code_id = ? LIMIT 1',
            [parentCd, codeId]
        );

        if (existing.length) {
            await mondb.query(`
                UPDATE com_code
                   SET code_nm = ?, sort_no = ?, option_value1 = ?,
                       option_value2 = ?, option_value3 = ?, use_yn = ?
                 WHERE parent_cd = ? AND code_id = ? AND del_yn = 'N'
            `, [codeNm, sortNo, ...optionValues, useYn, parentCd, codeId]);
            return;
        }

        const duplicateId = await mondb.query(
            'SELECT code_id FROM com_code WHERE code_id = ? LIMIT 1',
            [codeId]
        );
        if (duplicateId.length) {
            throw validationError('코드 ID는 전체 계층에서 중복할 수 없습니다.', 409);
        }
        if (parentCd !== 'mst') {
            const parent = await mondb.query(
                "SELECT code_id FROM com_code WHERE code_id = ? AND del_yn = 'N' LIMIT 1",
                [parentCd]
            );
            if (!parent.length) {
                throw validationError('선택한 부모 코드가 없거나 삭제된 코드입니다.', 409);
            }
        }

        await mondb.query(`
            INSERT INTO com_code
                (parent_cd, code_id, code_nm, sort_no, option_value1,
                 option_value2, option_value3, use_yn)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [parentCd, codeId, codeNm, sortNo, ...optionValues, useYn]);
    },

    softDelete: async (input) => {
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            throw validationError('삭제할 코드 정보가 올바르지 않습니다.');
        }
        const parentCd = input.parent_cd === 'mst'
            ? 'mst'
            : requiredText(input.parent_cd, '부모 코드', 50);
        const codeId = requiredText(input.code_id, '코드 ID', 50);
        const children = await mondb.query(
            "SELECT code_id FROM com_code WHERE parent_cd = ? AND del_yn = 'N' LIMIT 1",
            [codeId]
        );
        if (children.length) {
            throw validationError('하위 코드가 남아 있어 삭제할 수 없습니다. 하위 코드부터 삭제해 주세요.', 409);
        }

        const result = await mondb.query(
            "UPDATE com_code SET del_yn = 'Y' WHERE parent_cd = ? AND code_id = ? AND del_yn = 'N'",
            [parentCd, codeId]
        );
        if (!result.affectedRows) {
            throw validationError('삭제할 코드가 없거나 이미 삭제되었습니다.', 404);
        }
    }
};

export default tcomCode;
