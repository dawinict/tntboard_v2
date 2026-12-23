import mondb from '../db/dbconn.js';

function validationError(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function text(value, field, maxLength, required = false) {
    if (value == null && !required) return null;
    if (typeof value !== 'string') {
        throw validationError(`${field} 값을 확인해 주세요.`);
    }
    const result = value.trim();
    if ((required && !result) || result.length > maxLength) {
        throw validationError(`${field}은(는) ${required ? '필수이며 ' : ''}${maxLength}자 이내로 입력해 주세요.`);
    }
    return result || null;
}

function dateTime(value, field) {
    if (typeof value !== 'string') throw validationError(`${field}을(를) 입력해 주세요.`);
    const normalized = value.trim().replace('T', ' ');
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(normalized)) {
        throw validationError(`${field} 형식이 올바르지 않습니다.`);
    }
    const fullValue = normalized.length === 16 ? `${normalized}:00` : normalized;
    const [date, time] = fullValue.split(' ');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute, second] = time.split(':').map(Number);
    const parsed = new Date(year, month - 1, day, hour, minute, second);
    if (
        parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 ||
        parsed.getDate() !== day || parsed.getHours() !== hour ||
        parsed.getMinutes() !== minute || parsed.getSeconds() !== second
    ) {
        throw validationError(`${field} 날짜/시간이 올바르지 않습니다.`);
    }
    return fullValue;
}

async function validateDepartmentBusiness(deptSeCd, bizSeCd, database = mondb) {
    const codes = await database.query(`
        SELECT B.code_id
          FROM com_code B
          JOIN com_code D
            ON D.parent_cd = 'divCd'
           AND D.code_id = B.option_value1
           AND D.del_yn = 'N'
         WHERE B.parent_cd = 'bizDiv'
           AND B.code_id = ?
           AND B.option_value1 = ?
           AND B.use_yn = 'Y'
           AND B.del_yn = 'N'
           AND D.use_yn = 'Y'
         LIMIT 1
    `, [bizSeCd, deptSeCd]);
    if (!codes.length) {
        throw validationError('선택한 부서와 업무코드의 연결을 확인해 주세요.');
    }
}

function normalizeMaster(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw validationError('작업 정보를 확인해 주세요.');
    }
    const bizSeCd = text(input.bizSeCd, '업무코드', 50, true);
    const deptSeCd = text(input.deptSeCd, '부서', 50, true);
    const importantYn = input.importantYn ?? 'N';
    if (importantYn !== 'Y' && importantYn !== 'N') {
        throw validationError('중요검증 여부는 Y 또는 N으로 입력해 주세요.');
    }
    return {
        jobName: text(input.jobName, '작업명', 200, true),
        deptSeCd,
        bizSeCd,
        inDataFileInfo: text(input.inDataFileInfo, 'IN 데이터파일 정보', 255),
        outDataFileInfo: text(input.outDataFileInfo, 'OUT 데이터파일 정보', 255),
        batchExecFile: text(input.batchExecFile, '배치 실행파일', 255),
        sourceName: text(input.sourceName, '소스명', 255),
        importantYn,
        jobId: text(input.jobId, '작업ID', 50, true),
    };
}

function normalizeDetail(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw validationError('회차 정보를 확인해 주세요.');
    }
    const batchStart = dateTime(input.batchStart, '배치 시작');
    const batchEnd = dateTime(input.batchEnd, '배치 종료');
    if (batchEnd < batchStart) {
        throw validationError('배치 종료 시각은 시작 시각보다 빠를 수 없습니다.');
    }
    return {
        inDataFile: text(input.inDataFile, 'IN 데이터파일', 255),
        outDataFile: text(input.outDataFile, 'OUT 데이터파일', 255),
        batchStart,
        batchEnd,
        verificationResult: text(input.verificationResult, '검증결과', 1000000),
    };
}

// CSV 텍스트 → 행 배열 (따옴표·"" 이스케이프·CRLF 지원, 빈 행 제외). texecScript.js 에서도 사용
export function parseCsv(csvText) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < csvText.length; index += 1) {
        const char = csvText[index];
        if (quoted) {
            if (char === '"' && csvText[index + 1] === '"') {
                field += '"';
                index += 1;
            } else if (char === '"') {
                quoted = false;
            } else {
                field += char;
            }
        } else if (char === '"' && field === '') {
            quoted = true;
        } else if (char === ',') {
            row.push(field);
            field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && csvText[index + 1] === '\n') index += 1;
            row.push(field);
            if (row.some((cell) => cell.trim())) rows.push(row);
            row = [];
            field = '';
        } else {
            field += char;
        }
    }
    if (quoted) throw validationError('CSV 파일에 닫히지 않은 따옴표가 있습니다.');
    row.push(field);
    if (row.some((cell) => cell.trim())) rows.push(row);
    return rows;
}

const batchJob = {
    normalizeQueryDateTime: (value, field) => dateTime(value, field),

    findMasters: async ({
        deptSeCd,
        bizSeCd,
        jobId = '',
        regDateTime = ''
    }) => {
        const conditions = ['M.div_cd = ?', 'M.biz_se_cd = ?'];
        const params = [deptSeCd, bizSeCd];
        if (jobId) {
            conditions.push('M.JOB_ID LIKE ?');
            params.push(`%${jobId}%`);
        }
        if (regDateTime) {
            conditions.push('M.created_at >= ?');
            params.push(regDateTime);
            conditions.push('M.created_at < DATE_ADD(?, INTERVAL 1 MINUTE)');
            params.push(regDateTime);
        }
        return mondb.query(`
            SELECT M.JOB_ID AS jobId, M.JOB_NAME AS jobName,
                   M.div_cd AS deptSeCd, DEPT.code_nm AS deptSeNm,
                   M.biz_se_cd AS bizSeCd, BIZ.code_nm AS bizSeNm,
                   M.IN_DATA_FILE_info AS inDataFileInfo,
                   M.OUT_DATA_FILE_info AS outDataFileInfo,
                   M.BATCH_EXEC_FILE AS batchExecFile,
                   M.SOURCE_NAME AS sourceName, M.IMPORTANT_YN AS importantYn,
                   M.created_at AS createdAt,
                   COUNT(D.jobID) AS historyCount
              FROM batch_job_mst M
              LEFT JOIN com_code BIZ
                ON BIZ.parent_cd = 'bizDiv'
               AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = M.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
               AND BIZ.del_yn = 'N'
              LEFT JOIN com_code DEPT
                ON DEPT.parent_cd = 'divCd'
               AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = M.div_cd COLLATE utf8mb4_uca1400_ai_ci
               AND DEPT.del_yn = 'N'
              LEFT JOIN batch_job_dtl D ON D.jobID = M.JOB_ID
             WHERE ${conditions.join(' AND ')}
             GROUP BY M.JOB_ID, M.JOB_NAME, M.div_cd, DEPT.code_nm,
                      M.biz_se_cd, BIZ.code_nm, M.IN_DATA_FILE_info,
                      M.OUT_DATA_FILE_info, M.BATCH_EXEC_FILE,
                      M.SOURCE_NAME, M.IMPORTANT_YN, M.created_at
             ORDER BY M.created_at DESC, M.JOB_ID
        `, params);
    },

    saveMaster: async (input, jobId = null) => {
        const master = normalizeMaster({
            ...input,
            jobId: jobId ?? input.jobId
        });
        await validateDepartmentBusiness(master.deptSeCd, master.bizSeCd);
        const values = [
            master.jobName, master.deptSeCd, master.bizSeCd,
            master.inDataFileInfo, master.outDataFileInfo,
            master.batchExecFile, master.sourceName, master.importantYn,
        ];
        if (jobId === null) {
            try {
                await mondb.query(`
                    INSERT INTO batch_job_mst
                        (JOB_ID, JOB_NAME, div_cd, biz_se_cd,
                         IN_DATA_FILE_info, OUT_DATA_FILE_info, BATCH_EXEC_FILE,
                         SOURCE_NAME, IMPORTANT_YN)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [master.jobId, ...values]);
            } catch (error) {
                if (error.code === 'ER_DUP_ENTRY') {
                    throw validationError('이미 등록된 작업ID입니다. 다른 작업ID를 입력해 주세요.', 409);
                }
                throw error;
            }
            return master.jobId;
        }
        const result = await mondb.query(`
            UPDATE batch_job_mst
               SET JOB_NAME = ?, div_cd = ?, biz_se_cd = ?,
                   IN_DATA_FILE_info = ?, OUT_DATA_FILE_info = ?,
                   BATCH_EXEC_FILE = ?, SOURCE_NAME = ?, IMPORTANT_YN = ?
             WHERE JOB_ID = ?
        `, [...values, jobId]);
        if (!result.affectedRows) {
            const existing = await mondb.query('SELECT JOB_ID FROM batch_job_mst WHERE JOB_ID = ? LIMIT 1', [jobId]);
            if (!existing.length) throw validationError('수정할 작업을 찾을 수 없습니다.', 404);
        }
        return jobId;
    },

    removeMaster: async (jobId) => {
        const rows = await mondb.query('SELECT COUNT(*) AS historyCount FROM batch_job_dtl WHERE jobID = ?', [jobId]);
        if (Number(rows[0]?.historyCount ?? 0) > 0) {
            throw validationError('작업 이력이 등록되어 있어 삭제할 수 없습니다.', 409);
        }
        const result = await mondb.query('DELETE FROM batch_job_mst WHERE JOB_ID = ?', [jobId]);
        if (!result.affectedRows) throw validationError('삭제할 작업을 찾을 수 없습니다.', 404);
    },

    findShells: async ({ bizSeCd }) => mondb.query(`
        SELECT id AS logId, file_name AS fileName, file_path AS filePath,
               src_server AS srcServer, tgt_server AS tgtServer
          FROM rsync_terastream_logs
         WHERE biz_se_cd = ?
           AND LOWER(file_ext) = 'sh'
         ORDER BY file_path, file_name, id DESC
    `, [bizSeCd]),

    findHistory: async ({ jobId = '', deptSeCd = '', bizSeCd = '', fromDateTime = '', toDateTime = '' }) => {
        const conditions = [];
        const params = [];
        if (jobId) {
            conditions.push('M.JOB_ID = ?');
            params.push(jobId);
        } else {
            conditions.push('M.div_cd = ?', 'M.biz_se_cd = ?');
            params.push(deptSeCd, bizSeCd);
        }
        if (fromDateTime) {
            conditions.push('D.BATCH_START >= ?');
            params.push(fromDateTime);
        }
        if (toDateTime) {
            conditions.push('D.BATCH_END <= ?');
            params.push(toDateTime);
        }
        return mondb.query(`
            SELECT D.jobID AS jobId, M.JOB_NAME AS jobName,
                   M.div_cd AS deptSeCd, DEPT.code_nm AS deptSeNm,
                   M.biz_se_cd AS bizSeCd, BIZ.code_nm AS bizSeNm,
                   D.seq AS seq, D.IN_DATA_FILE AS inDataFile,
                   D.OUT_DATA_FILE AS outDataFile,
                   D.BATCH_START AS batchStart, D.BATCH_END AS batchEnd,
                   D.VERIFI_RSLT AS verificationResult, D.created_at AS createdAt
              FROM batch_job_dtl D
              JOIN batch_job_mst M ON M.JOB_ID = D.jobID
              LEFT JOIN com_code BIZ
                ON BIZ.parent_cd = 'bizDiv'
               AND BIZ.code_id COLLATE utf8mb4_uca1400_ai_ci = M.biz_se_cd COLLATE utf8mb4_uca1400_ai_ci
               AND BIZ.del_yn = 'N'
              LEFT JOIN com_code DEPT
                ON DEPT.parent_cd = 'divCd'
               AND DEPT.code_id COLLATE utf8mb4_uca1400_ai_ci = M.div_cd COLLATE utf8mb4_uca1400_ai_ci
               AND DEPT.del_yn = 'N'
             WHERE ${conditions.join(' AND ')}
             ORDER BY D.BATCH_START DESC, D.jobID, D.seq DESC
        `, params);
    },

    saveDetail: async (jobId, input, seq = null) => {
        const detail = normalizeDetail(input);
        const jobs = await mondb.query('SELECT JOB_ID FROM batch_job_mst WHERE JOB_ID = ? LIMIT 1', [jobId]);
        if (!jobs.length) throw validationError('작업ID가 존재하지 않습니다.', 404);
        if (seq === null) {
            const current = await mondb.query('SELECT COALESCE(MAX(seq), 0) AS lastSeq FROM batch_job_dtl WHERE jobID = ?', [jobId]);
            const nextSeq = Number(current[0]?.lastSeq ?? 0) + 1;
            await mondb.query(`
                INSERT INTO batch_job_dtl
                    (jobID, seq, IN_DATA_FILE, OUT_DATA_FILE, BATCH_START, BATCH_END, VERIFI_RSLT)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [jobId, nextSeq, detail.inDataFile, detail.outDataFile, detail.batchStart, detail.batchEnd, detail.verificationResult]);
            return nextSeq;
        }
        const result = await mondb.query(`
            UPDATE batch_job_dtl
               SET IN_DATA_FILE = ?, OUT_DATA_FILE = ?, BATCH_START = ?,
                   BATCH_END = ?, VERIFI_RSLT = ?
             WHERE jobID = ? AND seq = ?
        `, [detail.inDataFile, detail.outDataFile, detail.batchStart, detail.batchEnd, detail.verificationResult, jobId, seq]);
        if (!result.affectedRows) {
            const existing = await mondb.query('SELECT seq FROM batch_job_dtl WHERE jobID = ? AND seq = ? LIMIT 1', [jobId, seq]);
            if (!existing.length) throw validationError('수정할 회차 이력을 찾을 수 없습니다.', 404);
        }
        return seq;
    },

    importDetails: async (jobId, csvText) => {
        if (!csvText || !csvText.trim()) throw validationError('가져올 CSV 파일 내용이 없습니다.');
        const rows = parseCsv(csvText.replace(/^\uFEFF/, ''));
        const headers = rows.shift()?.map((header) => header.trim().toUpperCase());
        const expectedHeaders = ['IN_DATA_FILE', 'OUT_DATA_FILE', 'BATCH_START', 'BATCH_END', 'VERIFI_RSLT'];
        if (!headers || headers.length !== expectedHeaders.length ||
            headers.some((header, index) => header !== expectedHeaders[index])) {
            throw validationError(`CSV 첫 행은 다음 컬럼 순서여야 합니다: ${expectedHeaders.join(',')}`);
        }
        if (!rows.length) throw validationError('CSV에 등록할 데이터 행이 없습니다.');
        const details = rows.map((row, index) => {
            if (row.length !== expectedHeaders.length) {
                throw validationError(`${index + 2}행의 컬럼 수가 올바르지 않습니다.`);
            }
            try {
                return normalizeDetail({
                    inDataFile: row[0],
                    outDataFile: row[1],
                    batchStart: row[2],
                    batchEnd: row[3],
                    verificationResult: row[4],
                });
            } catch (error) {
                throw validationError(`${index + 2}행: ${error.message}`);
            }
        });

        const connection = await mondb.getConnection();
        try {
            await connection.beginTransaction();
            const jobs = await connection.query('SELECT JOB_ID FROM batch_job_mst WHERE JOB_ID = ? LIMIT 1', [jobId]);
            if (!jobs.length) throw validationError('작업ID가 존재하지 않습니다.', 404);
            const current = await connection.query('SELECT COALESCE(MAX(seq), 0) AS lastSeq FROM batch_job_dtl WHERE jobID = ?', [jobId]);
            const firstSeq = Number(current[0]?.lastSeq ?? 0) + 1;
            for (const [index, detail] of details.entries()) {
                await connection.query(`
                    INSERT INTO batch_job_dtl
                        (jobID, seq, IN_DATA_FILE, OUT_DATA_FILE, BATCH_START, BATCH_END, VERIFI_RSLT)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `, [jobId, firstSeq + index, detail.inDataFile, detail.outDataFile, detail.batchStart, detail.batchEnd, detail.verificationResult]);
            }
            await connection.commit();
            return details.length;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    },

    importMasters: async (csvText) => {
        if (!csvText || !csvText.trim()) throw validationError('가져올 CSV 파일 내용이 없습니다.');
        const rows = parseCsv(csvText.replace(/^\uFEFF/, ''));
        const headers = rows.shift()?.map((header) => header.trim().toUpperCase());
        const expectedHeaders = [
            'JOB_ID',
            'JOB_NAME',
            'DIV_CD',
            'BIZ_SE_CD',
            'IN_DATA_FILE_INFO',
            'OUT_DATA_FILE_INFO',
            'BATCH_EXEC_FILE',
            'SOURCE_NAME',
            'IMPORTANT_YN'
        ];
        if (!headers || headers.length !== expectedHeaders.length ||
            headers.some((header, index) => header !== expectedHeaders[index])) {
            throw validationError(`CSV 첫 행은 다음 컬럼 순서여야 합니다: ${expectedHeaders.join(',')}`);
        }
        if (!rows.length) throw validationError('CSV에 등록할 데이터 행이 없습니다.');

        const seenJobIds = new Set();
        const masters = rows.map((row, index) => {
            if (row.length !== expectedHeaders.length) {
                throw validationError(`${index + 2}행의 컬럼 수가 올바르지 않습니다.`);
            }
            try {
                const master = normalizeMaster({
                    jobId: row[0],
                    jobName: row[1],
                    deptSeCd: row[2],
                    bizSeCd: row[3],
                    inDataFileInfo: row[4] || null,
                    outDataFileInfo: row[5] || null,
                    batchExecFile: row[6] || null,
                    sourceName: row[7] || null,
                    importantYn: row[8].trim() || 'N'
                });
                const normalizedJobId = master.jobId.toLocaleLowerCase();
                if (seenJobIds.has(normalizedJobId)) {
                    throw validationError(`중복 작업ID입니다: ${master.jobId}`);
                }
                seenJobIds.add(normalizedJobId);
                return master;
            } catch (error) {
                throw validationError(`${index + 2}행: ${error.message}`);
            }
        });

        const connection = await mondb.getConnection();
        try {
            await connection.beginTransaction();
            for (const [index, master] of masters.entries()) {
                await validateDepartmentBusiness(master.deptSeCd, master.bizSeCd, connection);
                try {
                    await connection.query(`
                        INSERT INTO batch_job_mst
                            (JOB_ID, JOB_NAME, div_cd, biz_se_cd,
                             IN_DATA_FILE_info, OUT_DATA_FILE_info, BATCH_EXEC_FILE,
                             SOURCE_NAME, IMPORTANT_YN)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `, [
                        master.jobId,
                        master.jobName,
                        master.deptSeCd,
                        master.bizSeCd,
                        master.inDataFileInfo,
                        master.outDataFileInfo,
                        master.batchExecFile,
                        master.sourceName,
                        master.importantYn
                    ]);
                } catch (error) {
                    if (error.code === 'ER_DUP_ENTRY') {
                        throw validationError(`${index + 2}행: 이미 등록된 작업ID입니다: ${master.jobId}`, 409);
                    }
                    throw error;
                }
            }
            await connection.commit();
            return masters.length;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    },
};

export default batchJob;
