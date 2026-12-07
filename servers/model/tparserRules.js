import mondb from '../db/dbconn.js';

function validationError(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function requiredText(value, field, maxLength) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
        throw validationError(`${field}은(는) 필수이며 ${maxLength}자 이내로 입력해 주세요.`);
    }
    return value.trim();
}

async function validateCodes(parentCd, codeIds, field) {
    const placeholders = codeIds.map(() => '?').join(', ');
    const rows = await mondb.query(`
        SELECT code_id
          FROM com_code
         WHERE parent_cd = ?
           AND code_id IN (${placeholders})
           AND use_yn = 'Y'
           AND del_yn = 'N'
    `, [parentCd, ...codeIds]);
    if (rows.length !== codeIds.length) {
        throw validationError(`${field}에 등록되지 않았거나 미사용 상태인 공통 코드가 포함되어 있습니다.`);
    }
}

function normalizeRule(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw validationError('저장할 룰 정보가 올바르지 않습니다.');
    }

    const ruleName = requiredText(input.rule_name, '룰 명칭', 100);
    const searchKeyword = requiredText(input.search_keyword, '탐색 키워드', 100);
    const description = input.description == null ? '' : input.description;
    if (typeof description !== 'string' || description.length > 255) {
        throw validationError('설명은 255자 이내로 입력해 주세요.');
    }

    if (!Array.isArray(input.target_ext) || input.target_ext.length === 0) {
        throw validationError('대상 확장자를 하나 이상 선택해 주세요.');
    }
    const targetExt = [...new Set(input.target_ext.map((value) => {
        if (typeof value !== 'string' || !value.trim() || value.includes(',')) {
            throw validationError('대상 확장자 코드가 올바르지 않습니다.');
        }
        return value.trim();
    }))];
    if (targetExt.join(',').length > 50) {
        throw validationError('대상 확장자 목록이 저장 가능한 길이를 초과했습니다.');
    }

    const refType = requiredText(input.ref_type, '결과 타입', 20);
    const isActive = input.is_active;
    if (isActive !== 'Y' && isActive !== 'N') {
        throw validationError('사용 여부는 Y 또는 N이어야 합니다.');
    }

    return {
        ruleName,
        targetExt,
        searchKeyword,
        refType,
        isActive,
        description: description.trim() || null,
    };
}

const tparserRules = {
    list: async () => mondb.query(`
        SELECT rule_id, rule_name, target_ext, search_keyword, ref_type,
               is_active, description, created_at
          FROM terastream_parse_rules
         ORDER BY rule_id DESC
    `),

    save: async (input, ruleId = null) => {
        const rule = normalizeRule(input);
        await validateCodes('trgExt', rule.targetExt, '대상 확장자');
        await validateCodes('parsRsltType', [rule.refType], '결과 타입');

        const values = [
            rule.ruleName,
            rule.targetExt.join(','),
            rule.searchKeyword,
            rule.refType,
            rule.isActive,
            rule.description,
        ];

        if (ruleId === null) {
            const result = await mondb.query(`
                INSERT INTO terastream_parse_rules
                    (rule_name, target_ext, search_keyword, ref_type, is_active, description)
                VALUES (?, ?, ?, ?, ?, ?)
            `, values);
            return result.insertId;
        }

        const result = await mondb.query(`
            UPDATE terastream_parse_rules
               SET rule_name = ?, target_ext = ?, search_keyword = ?,
                   ref_type = ?, is_active = ?, description = ?
             WHERE rule_id = ?
        `, [...values, ruleId]);
        if (!result.affectedRows) {
            const existing = await mondb.query(
                'SELECT rule_id FROM terastream_parse_rules WHERE rule_id = ? LIMIT 1',
                [ruleId]
            );
            if (!existing.length) {
                throw validationError('수정할 룰을 찾을 수 없습니다.', 404);
            }
        }
        return ruleId;
    },

    remove: async (ruleId) => {
        const result = await mondb.query(
            'DELETE FROM terastream_parse_rules WHERE rule_id = ?',
            [ruleId]
        );
        if (!result.affectedRows) {
            throw validationError('삭제할 룰을 찾을 수 없습니다.', 404);
        }
    },
};

export default tparserRules;
