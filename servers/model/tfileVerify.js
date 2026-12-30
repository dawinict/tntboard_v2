// =============================================================
// tfileVerify.js — 파일검증 조회 (읽기만 함)
//   trns_hist_mst(이관 회차) + trns_hist_dtl(이관한 파일) + trns_file_tobe(TO-BE 값). 판정 기준은 fileVerifyRules.js
// =============================================================
import mondb from '../db/dbconn.js';
import { PAGE_SIZE, RESULTS, TOBE_COUNT, TOBE_SIZE, basisSql, resultSql } from './fileVerifyRules.js';

const FROM = `
      FROM trns_hist_mst m
      JOIN trns_hist_dtl d
        ON d.trns_dt = m.trns_dt AND d.trns_se = m.trns_se AND d.trns_deg = m.trns_deg
      LEFT JOIN trns_file_tobe t
        ON t.trns_dt = d.trns_dt AND t.trns_se = d.trns_se AND t.trns_deg = d.trns_deg AND t.seq = d.seq`;

/** 검색어에 든 % 와 _ 를 '아무 글자'가 아니라 글자 그대로 찾게 함 */
const likeText = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/** 부서에 속한 업무코드 (공통코드 bizDiv 의 option_value1 = 부서코드) */
async function findBizCodes(dept) {
    const rows = await mondb.query(
        "SELECT code_id FROM com_code WHERE parent_cd = 'bizDiv' AND del_yn = 'N' AND option_value1 = ?", [dept]);
    return rows.map((row) => row.code_id);
}

/** 입력한 조건만 골라 WHERE 를 만듦. 결과(정상·불일치) 조건은 건수를 셀 때 빼야 해서 여기에 넣지 않음 */
async function makeWhere({ from, to, trnsSe, dept, bizCode, fileName }) {
    const parts = [];
    const values = [];
    const add = (sql, value) => { parts.push(sql); values.push(value); };
    if (from) add('m.trns_dt >= ?', from);
    if (to) add('m.trns_dt <= ?', to);
    if (trnsSe) add('m.trns_se = ?', trnsSe);
    if (bizCode) add('m.biz_se_cd = ?', bizCode);
    if (fileName) add('d.file_nm LIKE ?', likeText(fileName));
    if (dept) {
        const codes = await findBizCodes(dept);
        add('m.biz_se_cd IN (?)', codes.length ? codes : ['']);   // 업무코드가 없는 부서는 0건
    }
    return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', values };
}

/** 결과별 파일 수. 예: { OK: 0, DIFF: 0, NO_TOBE: 663, NO_ASIS: 0 } */
async function countByResult(where) {
    const rows = await mondb.query(
        `SELECT ${resultSql()} AS result, COUNT(*) AS cnt ${FROM} ${where.sql} GROUP BY result`, where.values);
    const counts = Object.fromEntries(RESULTS.map((result) => [result, 0]));
    rows.forEach((row) => { counts[row.result] = row.cnt; });
    return counts;
}

async function findRows(where, { result, page }) {
    const having = result ? 'HAVING result = ?' : '';
    const values = result ? [...where.values, result] : where.values;
    return mondb.query(`
        SELECT m.trns_dt AS trnsDt, m.trns_se AS trnsSe, m.trns_deg AS trnsDeg, d.seq,
               m.biz_se_cd AS bizCode, d.file_path AS filePath, d.file_nm AS fileName,
               d.asis_file_sz AS asisSize, ${TOBE_SIZE} AS tobeSize,
               d.asis_rcd_cnt AS asisCount, ${TOBE_COUNT} AS tobeCount,
               t.sample_yn AS sampleYn, ${basisSql()} AS basis, ${resultSql()} AS result
          ${FROM} ${where.sql} ${having}
         ORDER BY m.trns_dt DESC, m.trns_se, m.trns_deg DESC, d.seq
         LIMIT ? OFFSET ?`, [...values, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
}

const tfileVerify = {
    search: async (conditions) => {
        const where = await makeWhere(conditions);
        const counts = await countByResult(where);
        const rows = await findRows(where, conditions);
        const all = Object.values(counts).reduce((sum, count) => sum + count, 0);
        const total = conditions.result ? counts[conditions.result] : all;
        return { rows, page: conditions.page, size: PAGE_SIZE, total, all, counts };
    },
};

export default tfileVerify;
