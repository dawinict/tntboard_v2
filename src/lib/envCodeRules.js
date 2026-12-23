// =============================================================
// envCodeRules.js — 환경변수 코드(env_code) 입력 검증 규칙
//   화면(src/lib/EnvCodeManagement.svelte)과 서버(servers/model/tenvCode.js)가 함께 사용
//   → 규칙을 바꿀 때는 이 파일만 고치면 양쪽에 같이 적용됨
// =============================================================

/** @typedef {"group_code" | "biz_se_cd" | "code" | "code_name" | "env_name" | "option_value1"} FieldKey */
/** @typedef {{ env: string, name: string, suffix: string }} ParsedCode */
/**
 * @typedef {{ group_code: string, biz_se_cd: string | null, code: string, code_name: string,
 *             env_name: string, option_value1: string | null }} EnvCodeValue
 */

// 원본코드: $$[환경변수명] 뒤에 /경로조각 이 0개 이상 (공백·빈 조각(//)·끝 슬래시 불가)
const CODE_RE = /^\$\$\[([A-Za-z0-9_]+)\]((?:\/[^\s/]+)*)$/;
// 경로: / 로 시작하는 절대경로 (공백·// ·끝 슬래시 불가, 루트 "/" 단독은 불가)
const PATH_RE = /^(?:\/[^\s/]+)+$/;
// 분류: 영문·숫자·_·-   업무코드 / 변수명: 영문·숫자·_
const GROUP_RE = /^[A-Za-z0-9_-]+$/;
const WORD_RE = /^[A-Za-z0-9_]+$/;

/** @type {Record<FieldKey, string>} */
export const ENV_CODE_LABELS = {
  group_code: "분류",
  biz_se_cd: "업무코드",
  code: "원본코드",
  code_name: "원본경로",
  env_name: "환경경로",
  option_value1: "변수명",
};
/** @type {FieldKey[]} */
const KEYS = ["group_code", "biz_se_cd", "code", "code_name", "env_name", "option_value1"];

/**
 * 문자열이면 앞뒤 공백(전각 공백·탭·개행 포함)을 지움. null/undefined 는 "", 문자열이 아니면 undefined
 * @param {unknown} value
 * @returns {string | undefined}
 */
function clean(value) {
  if (value == null) return "";
  return typeof value === "string" ? value.trim() : undefined;
}

/**
 * "$$[DR_UN_SYB]/MAN" → { env: "$$[DR_UN_SYB]", name: "DR_UN_SYB", suffix: "/MAN" } (형식이 틀리면 null)
 * @param {unknown} code
 * @returns {ParsedCode | null}
 */
export function parseEnvCode(code) {
  const match = CODE_RE.exec(typeof code === "string" ? code.trim() : "");
  return match ? { env: `$$[${match[1]}]`, name: match[1], suffix: match[2] } : null;
}

/**
 * 입력값 검증
 * @param {unknown} input 화면 폼 / 요청 본문
 * @returns {{ errors: Partial<Record<FieldKey, string>>, value: EnvCodeValue }}
 *   errors: 항목별 오류 메시지 (비어 있으면 통과)
 *   value : 앞뒤 공백 제거·대문자 변환·변수명 자동 채움까지 마친 저장용 값
 */
export function validateEnvCode(input) {
  /** @type {Partial<Record<FieldKey, string>>} */
  const errors = {};
  /** @type {Record<string, unknown>} */
  const src = input && typeof input === "object" ? /** @type {Record<string, unknown>} */ (input) : {};
  /** @type {Record<FieldKey, string>} */
  const v = { group_code: "", biz_se_cd: "", code: "", code_name: "", env_name: "", option_value1: "" };
  for (const key of KEYS) {
    const text = clean(src[key]);
    if (text === undefined) errors[key] = `${ENV_CODE_LABELS[key]} 값이 올바르지 않습니다.`;
    v[key] = text ?? "";
  }

  /** 필수 항목: 비었거나 공백만 있으면 오류 @param {FieldKey} key @param {number} max */
  const need = (key, max) => {
    if (errors[key]) return false;
    if (!v[key]) { errors[key] = `${ENV_CODE_LABELS[key]}을(를) 입력해 주세요. (공백만 입력할 수 없습니다)`; return false; }
    if (v[key].length > max) { errors[key] = `${ENV_CODE_LABELS[key]}은(는) ${max}자 이내로 입력해 주세요.`; return false; }
    return true;
  };
  /** 선택 항목: 값이 있을 때만 검사 @param {FieldKey} key @param {number} max */
  const optional = (key, max) => {
    if (errors[key] || !v[key]) return false;
    if (v[key].length > max) { errors[key] = `${ENV_CODE_LABELS[key]}은(는) ${max}자 이내로 입력해 주세요.`; return false; }
    return true;
  };
  /** 경로 형식 @param {FieldKey} key */
  const checkPath = (key) => {
    if (!need(key, 100)) return false;
    if (PATH_RE.test(v[key])) return true;
    errors[key] = /\s/.test(v[key])
      ? `${ENV_CODE_LABELS[key]}에는 공백을 넣을 수 없습니다.`
      : `${ENV_CODE_LABELS[key]}는 / 로 시작하는 절대경로여야 하고, // 나 끝의 / 는 쓸 수 없습니다. (예: /fsshare21/batch/unload)`;
    return false;
  };

  // 분류
  if (need("group_code", 50) && !GROUP_RE.test(v.group_code)) {
    errors.group_code = "분류는 영문, 숫자, _, - 만 입력할 수 있습니다. (공백 불가)";
  }

  // 업무코드 (선택, 대문자로 저장)
  v.biz_se_cd = v.biz_se_cd.toUpperCase();
  if (optional("biz_se_cd", 50) && !WORD_RE.test(v.biz_se_cd)) {
    errors.biz_se_cd = "업무코드는 영문, 숫자, _ 만 입력할 수 있습니다. (공백 불가)";
  }

  // 원본코드
  /** @type {ParsedCode | null} */
  let parsed = null;
  if (need("code", 100)) {
    parsed = parseEnvCode(v.code);
    if (!parsed) {
      errors.code = /\s/.test(v.code)
        ? "원본코드에는 공백을 넣을 수 없습니다."
        : "원본코드는 $$[환경변수명] 또는 $$[환경변수명]/경로 형식이어야 합니다. (환경변수명은 영문·숫자·_, 예: $$[DR_UN_SYB]/MAN)";
    } else if (parsed.env.length > 50) {
      errors.code = "환경변수($$[...] 부분)는 50자 이내여야 합니다.";
      parsed = null;
    }
  }

  // 원본경로 / 환경경로
  const codeNameOk = checkPath("code_name");
  const envNameOk = checkPath("env_name");

  // 세 값의 관계: 원본경로 = 환경경로 + 원본코드의 $$[...] 뒤 경로
  if (parsed && codeNameOk && envNameOk) {
    const expected = v.env_name + parsed.suffix;
    if (v.code_name !== expected) {
      errors.code_name = `원본경로가 환경경로 + 원본코드 경로와 맞지 않습니다. (예상: ${expected})`;
    }
  }

  // 변수명 (선택, 비우면 환경변수명으로 채움)
  if (optional("option_value1", 100) && !WORD_RE.test(v.option_value1)) {
    errors.option_value1 = "변수명은 영문, 숫자, _ 만 입력할 수 있습니다. (공백 불가)";
  }
  if (!v.option_value1 && parsed) v.option_value1 = parsed.name;

  return {
    errors,
    value: {
      group_code: v.group_code,
      biz_se_cd: v.biz_se_cd || null,
      code: v.code,
      code_name: v.code_name,
      env_name: v.env_name,
      option_value1: v.option_value1 || null,
    },
  };
}
