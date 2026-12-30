// =============================================================
// fileVerifyRules.js — 파일검증의 설정과 판정 기준
//   무엇이 같으면 정상인지, TO-BE 값을 어느 칸에서 읽는지는 이 파일만 고치면 됩니다.
//   쓰는 곳: tfileVerify.js(조회)
// =============================================================

// ===== 설정 =====
export const PAGE_SIZE = 50;   // 한 페이지에 보여주는 파일 수

// TO-BE 값을 읽는 칸 (t = trns_file_tobe 테이블). 이 테이블에 없는 파일은 'TO-BE 값 없음'이 됨
export const TOBE_SIZE = 't.tobe_file_sz';
export const TOBE_COUNT = 't.tobe_rcd_cnt';

// 정상 기준. 기본은 건수가 같으면 정상
export const CHECK_SIZE = false;          // true: 건수가 있는 파일도 크기까지 같아야 정상
export const SIZE_IF_NO_COUNT = true;     // true: AS-IS 건수가 없는 파일(.sh, .sql 등)은 크기로 비교 / false: 비교하지 않음

/** 결과 코드. 화면에 보이는 이름은 src/lib/components/fileVerify.ts 에 있음 */
export const RESULTS = ['OK', 'DIFF', 'NO_TOBE', 'NO_ASIS'];

/** 무엇으로 비교할지 정하는 SQL. COUNT(건수) · SIZE(크기) · NULL(AS-IS 값이 없어 비교 못 함) */
export function basisSql({ sizeIfNoCount = SIZE_IF_NO_COUNT } = {}) {
    const sizeRule = sizeIfNoCount ? "WHEN d.asis_file_sz IS NOT NULL THEN 'SIZE'" : '';
    return `CASE WHEN d.asis_rcd_cnt IS NOT NULL THEN 'COUNT' ${sizeRule} END`;
}

/** 크기를 비교하는 SQL */
function sizeResultSql(tobeSize) {
    return `CASE
        WHEN ${tobeSize} IS NULL THEN 'NO_TOBE'
        WHEN d.asis_file_sz IS NULL THEN 'NO_ASIS'
        WHEN d.asis_file_sz <> ${tobeSize} THEN 'DIFF'
        ELSE 'OK' END`;
}

/**
 * 파일 1개의 결과를 정하는 SQL. 위에서부터 차례로 보고, 먼저 맞는 것이 결과가 됨
 * 값이 없는 파일은 비교할 수 없으므로 불일치로 세지 않음
 */
export function resultSql({ tobeSize = TOBE_SIZE, tobeCount = TOBE_COUNT, checkSize = CHECK_SIZE, sizeIfNoCount } = {}) {
    const basis = basisSql({ sizeIfNoCount });
    return `CASE
        WHEN ${basis} IS NULL THEN 'NO_ASIS'
        WHEN ${basis} = 'SIZE' THEN ${sizeResultSql(tobeSize)}
        WHEN ${tobeCount} IS NULL THEN 'NO_TOBE'
        WHEN d.asis_rcd_cnt <> ${tobeCount} THEN 'DIFF'
        ELSE ${checkSize ? sizeResultSql(tobeSize) : "'OK'"} END`;
}
