import mondb from '../db/dbconn.js';

// ===== 설정: 파일 하나가 IN 인지 OUT 인지 정하는 기준 =====
// 1) io_se 칸에 적힌 값  2) 비어 있으면 폴더 이름이 정확히 input · output 인지  3) 그래도 모르면 짐작하지 않고 NONE(구분 없음)
const IO_SQL = `CASE
    WHEN d.io_se IN ('IN', 'OUT') THEN d.io_se
    WHEN CONCAT('/', d.file_path, '/') LIKE '%/input/%' THEN 'IN'
    WHEN CONCAT('/', d.file_path, '/') LIKE '%/output/%' THEN 'OUT'
    ELSE 'NONE' END`;

// 보여 줄 구분 목록. 예: ('OUT', true) → ['OUT', 'NONE']
const ioList = (io, withNone) => (withNone ? [io, 'NONE'] : [io]);

const transferHistory = {
    findMasters: async ({ trnsDt, trnsSe, bizSeCd, io, withNone }) => {
        const conditions = [];
        const params = [];
        if (trnsDt) {
            conditions.push('m.trns_dt = ?');
            params.push(trnsDt);
        }
        if (trnsSe) {
            conditions.push('m.trns_se = ?');
            params.push(trnsSe);
        }
        if (bizSeCd) {
            conditions.push('m.biz_se_cd = ?');
            params.push(bizSeCd);
        }

        if (io) {   // 그 구분의 파일이 하나도 없는 회차는 빠지고, 파일 수도 그 구분만 셈
            conditions.push(`d.seq IS NOT NULL AND ${IO_SQL} IN (?)`);
            params.push(ioList(io, withNone));
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        return mondb.query(`
            SELECT m.trns_dt, m.trns_se, m.trns_deg, m.biz_se_cd,
                   m.code_reg_yn, m.reg_dt,
                   COUNT(d.seq) AS file_count
              FROM trns_hist_mst m
              LEFT JOIN trns_hist_dtl d
                ON d.trns_dt = m.trns_dt
               AND d.trns_se = m.trns_se
               AND d.trns_deg = m.trns_deg
              ${where}
             GROUP BY m.trns_dt, m.trns_se, m.trns_deg, m.biz_se_cd,
                      m.code_reg_yn, m.reg_dt
             ORDER BY m.trns_dt DESC, m.trns_se, m.trns_deg DESC
        `, params);
    },

    findDetails: async ({ trnsDt, trnsSe, trnsDeg, io, withNone }) => mondb.query(`
        SELECT d.trns_dt, d.trns_se, d.trns_deg, d.seq, d.file_path,
               d.file_nm, d.file_ext, d.trns_cmpt_yn, d.reg_dt, ${IO_SQL} AS io
          FROM trns_hist_dtl d
         WHERE d.trns_dt = ? AND d.trns_se = ? AND d.trns_deg = ?
           ${io ? `AND ${IO_SQL} IN (?)` : ''}
         ORDER BY d.seq
    `, io ? [trnsDt, trnsSe, trnsDeg, ioList(io, withNone)] : [trnsDt, trnsSe, trnsDeg]),

    /** 구분별 파일 수. 예: { IN: 0, OUT: 3, NONE: 660 } */
    countByIo: async () => {
        const rows = await mondb.query(`SELECT ${IO_SQL} AS io, COUNT(*) AS cnt FROM trns_hist_dtl d GROUP BY io`);
        const counts = { IN: 0, OUT: 0, NONE: 0 };
        rows.forEach((row) => { counts[row.io] = row.cnt; });
        return counts;
    }
};

export default transferHistory;
