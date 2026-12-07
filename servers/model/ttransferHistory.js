import mondb from '../db/dbconn.js';

const transferHistory = {
    findMasters: async ({ trnsDt, trnsSe, bizSeCd }) => {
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

    findDetails: async ({ trnsDt, trnsSe, trnsDeg }) => mondb.query(`
        SELECT trns_dt, trns_se, trns_deg, seq, file_path,
               file_nm, file_ext, trns_cmpt_yn, reg_dt
          FROM trns_hist_dtl
         WHERE trns_dt = ? AND trns_se = ? AND trns_deg = ?
         ORDER BY seq
    `, [trnsDt, trnsSe, trnsDeg])
};

export default transferHistory;
