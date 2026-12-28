// =============================================================
// execScriptRules.js — 스크립트 실행 관리 입력 검증 (화면 · 서버 공용)
//   화면: src/lib/ExecScriptManagement.svelte, ScriptExecution.svelte
//   서버: servers/model/texecScript.js, servers/model/execRunner.js
//   DB 제약(working/15_exec_script_생성.sql)과 같은 규칙 + 형식 규칙
//
// 각 validateXxx(input) → { errors: { 항목: 메시지 }, value: 다듬은 값 }
// =============================================================

/** @typedef {Record<string, string>} Errors */
/** @typedef {Record<string, any>} Input */

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;   // 줄바꿈·탭·NUL 등 (실행 인자에 섞이면 안 됨)
const FILE_NAME = /^[A-Za-z0-9._-]+$/;             // 스크립트 파일명: 경로 구분자 없음
const TYPE_NAME = /^[A-Za-z0-9_]+$/;               // 파라메터유형 · 업무코드

/** @param {unknown} value */
const text = (value) => (value == null ? '' : String(value)).trim();

/**
 * @param {Errors} errors
 * @param {string} key
 * @param {string} value
 * @param {string} label
 * @param {number} maxLength
 */
function required(errors, key, value, label, maxLength) {
    if (!value) errors[key] = `${label}을(를) 입력해 주세요.`;
    else if (value.length > maxLength) errors[key] = `${label}은(는) ${maxLength}자 이하로 입력해 주세요.`;
    else if (CONTROL_CHARS.test(value)) errors[key] = `${label}에 줄바꿈이나 제어문자를 넣을 수 없습니다.`;
}

/**
 * @param {Errors} errors
 * @param {string} key
 * @param {string} value
 * @param {string} label
 */
function yn(errors, key, value, label) {
    if (value !== 'Y' && value !== 'N') errors[key] = `${label}은(는) Y 또는 N 이어야 합니다.`;
}

/**
 * 파라메터유형이 '$' 로 시작하면 공통코드 목록으로 확장 → '$' 뒤 단어(공통코드 parent_cd), 아니면 ''
 * @param {unknown} type
 */
export function expandParent(type) {
    const value = text(type);
    return value.startsWith('$') ? value.slice(1) : '';
}

/**
 * exec_script_info
 * @param {Input} [input]
 */
export function validateScript(input = {}) {
    const value = {
        shell_nm: text(input.shell_nm),
        path: text(input.path),
        use_yn: text(input.use_yn || 'Y').toUpperCase(),
        script_desc: text(input.script_desc),
    };
    /** @type {Errors} */
    const errors = {};
    required(errors, 'shell_nm', value.shell_nm, '스크립트명', 100);
    if (!errors.shell_nm && !FILE_NAME.test(value.shell_nm)) {
        errors.shell_nm = '스크립트명은 영문·숫자·. _ - 만 쓸 수 있습니다. (경로는 실행경로에 입력)';
    }
    required(errors, 'path', value.path, '실행경로', 500);
    if (!errors.path && !/^(\/|[A-Za-z]:[\\/])/.test(value.path)) {
        errors.path = '실행경로는 / 로 시작하는 절대경로로 입력해 주세요.';
    }
    yn(errors, 'use_yn', value.use_yn, '사용여부');
    required(errors, 'script_desc', value.script_desc, '설명', 1000);
    return { errors, value };
}

/**
 * exec_script_params
 * @param {Input} [input]
 */
export function validateParam(input = {}) {
    const value = {
        type: text(input.type),
        is_editable: text(input.is_editable || 'N').toUpperCase(),
        sort_ord: Number(input.sort_ord),
    };
    /** @type {Errors} */
    const errors = {};
    required(errors, 'type', value.type, '파라메터유형', 50);
    if (!errors.type) {
        const name = value.type.startsWith('$') ? value.type.slice(1) : value.type;
        if (!TYPE_NAME.test(name)) errors.type = '파라메터유형은 영문·숫자·_ 만 쓸 수 있습니다. (공통코드 목록이면 앞에 $)';
    }
    yn(errors, 'is_editable', value.is_editable, '수정가능여부');
    if (!errors.type && !errors.is_editable && expandParent(value.type) && value.is_editable === 'Y') {
        errors.is_editable = '$ 파라메터는 공통코드 값이 들어가므로 수정가능으로 지정할 수 없습니다.';
    }
    if (input.sort_ord === '' || input.sort_ord == null || !Number.isInteger(value.sort_ord) || value.sort_ord < 1 || value.sort_ord > 999) {
        errors.sort_ord = '순서는 1 ~ 999 사이 정수로 입력해 주세요.';
    }
    return { errors, value };
}

/**
 * exec_params_value
 * @param {Input} [input]
 */
export function validateValue(input = {}) {
    const scriptId = text(input.script_id);
    const value = {
        script_id: scriptId ? Number(scriptId) : null,             // 비우면 null = 모든 스크립트에서 사용
        biz_se_cd: text(input.biz_se_cd).toUpperCase() || null,   // 비우면 null = 모든 업무 공통
        param_type: text(input.param_type),
        param_value: text(input.param_value),
    };
    /** @type {Errors} */
    const errors = {};
    if (value.script_id !== null && (!Number.isInteger(value.script_id) || value.script_id < 1)) errors.script_id = '적용할 스크립트가 올바르지 않습니다.';
    if (value.biz_se_cd) required(errors, 'biz_se_cd', value.biz_se_cd, '업무코드', 50);
    if (value.biz_se_cd && !errors.biz_se_cd && !TYPE_NAME.test(value.biz_se_cd)) errors.biz_se_cd = '업무코드는 영문·숫자·_ 만 쓸 수 있습니다.';
    required(errors, 'param_type', value.param_type, '파라메터유형', 50);
    if (!errors.param_type) {
        if (value.param_type.startsWith('$')) errors.param_type = '$ 파라메터는 공통코드에서 값을 가져오므로 값을 등록하지 않습니다.';
        else if (!TYPE_NAME.test(value.param_type)) errors.param_type = '파라메터유형은 영문·숫자·_ 만 쓸 수 있습니다.';
    }
    required(errors, 'param_value', value.param_value, '파라메터값', 500);
    return { errors, value };
}

const SECRET_TYPE = /pass|pwd|secret|token|credential|api_?key|(^|_)pw(_|$)/i;   // 화면에서 값을 가릴 파라메터유형

/** @param {unknown} type */
export const isSecret = (type) => SECRET_TYPE.test(text(type));

/**
 * 실행 명령어의 인자 1개 표시. 서버가 실행 이력에 남기는 명령어와 화면의 '자세히'가 같이 씀
 * @param {string} value
 */
export const quoteArg = (value) => `"${value}"`;

/**
 * 실행할 때 화면에서 넘어온 인자 1개 (수정가능 파라메터)
 * @param {unknown} input
 * @param {string} [label]
 */
export function validateArg(input, label = '파라메터') {
    const value = text(input);
    /** @type {Errors} */
    const errors = {};
    required(errors, 'value', value, label, 500);
    return { error: errors.value ?? '', value };
}
