// =============================================================
// tbatchJobFlowUpload.js — 배치 선후행 파일 업로드 (CSV 형식의 .dat → batch_job_flow)
//   1. 파일 글자를 UTF-8 로 맞춤 (엑셀에서 저장한 CSV 는 CP949 일 수 있음)
//   2. 첫 줄의 제목을 보고 어느 칸이 어느 컬럼인지 정함. 그래서 칸 순서는 상관없음
//   3. LOAD DATA 로 한 번에 넣음. 이미 있는 작업(수행시스템 + 작업명이 같음)은 파일 값으로 바뀜
//   한 줄이라도 문제가 있으면 전부 취소하고, 몇 번째 줄이 왜 문제인지 알려줌
// =============================================================
import { Readable } from 'node:stream';
import { openLoadDataConnection } from '../db/loadDataConnection.js';

// ---------- 설정 ----------
// 엑셀 제목 → 테이블 컬럼. 제목의 띄어쓰기와 줄바꿈은 무시하고 비교함
const COLUMN_BY_TITLE = {
    수행시스템: 'system_id',
    수행시스템한글명: 'system_nm',
    어플리케이션코드: 'app_cd',
    작업명: 'job_id',
    작업내용: 'job_desc',
    '자동화/수시': 'auto_div',
    병렬수행여부: 'parallel_yn',
    작업주기: 'job_cycle',
    배치작업기준일: 'base_day',
    선행작업명: 'prev_jobs',
    후행작업명: 'next_jobs',
    작업위치주소: 'job_path',
    실행파라메터: 'exec_param',
    온라인영향여부: 'online_yn',
    대외기관전송여부: 'external_yn',
};
const REQUIRED_TITLES = ['수행시스템', '작업명', '선행작업명', '후행작업명'];
const JOB_LIST_COLUMNS = ['prev_jobs', 'next_jobs'];   // 작업명이 여러 개 들어 있는 칸
// DB 가 알려주는 오류 번호 → 쉬운 설명
const ROW_PROBLEMS = {
    1048: '수행시스템이나 작업명이 비어 있습니다. 칸이 모자란 줄이 없는지도 확인해 주세요.',
    1261: '칸이 제목보다 적습니다.',
    1262: '칸이 제목보다 많습니다. 쉼표가 들어 있는 값은 큰따옴표(")로 감싸 주세요.',
    1406: '값이 너무 깁니다.',
};
const SEND_SIZE = 64 * 1024;   // DB 로 한 번에 보내는 크기

function badRequest(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

// ---------- 파일 읽기 ----------
function decodeText(fileBuffer) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(fileBuffer);
    } catch {
        return decodeKoreanText(fileBuffer);   // UTF-8 이 아니면 한글 윈도우 방식(CP949)으로 읽음
    }
}

// 드문 글자(예: 똠)는 이 방식으로 읽으면 깨진 표시(\u0080~\u009f)로 바뀜. 깨진 채 넣지 않고 다시 저장하도록 알려줌
function decodeKoreanText(fileBuffer) {
    const text = new TextDecoder('euc-kr').decode(fileBuffer);
    if (/[\u0080-\u009f\ufffd]/.test(text)) {
        throw badRequest('파일의 글자를 읽을 수 없습니다. 엑셀에서 "CSV UTF-8" 형식으로 다시 저장해 주세요.');
    }
    return text;
}

// 제목 줄이 끝나는 위치. 제목 안에도 줄바꿈이 있을 수 있어 따옴표 안의 줄바꿈은 건너뜀
function findTitleEnd(text) {
    let insideQuotes = false;
    for (let index = 0; index < text.length; index += 1) {
        if (text[index] === '"') insideQuotes = !insideQuotes;
        if (text[index] === '\n' && !insideQuotes) return index;
    }
    return text.length;
}

function splitFile(fileBuffer) {
    const text = decodeText(fileBuffer).replaceAll('\r\n', '\n').trimEnd();
    const titleEnd = findTitleEnd(text);
    const titles = text.slice(0, titleEnd).split(',').map((title) => title.replace(/["\s]/g, ''));
    // 마지막 줄도 줄바꿈으로 끝나야 DB 가 칸 수가 맞는지 검사함
    const rowsText = `${text.slice(titleEnd + 1)}\n`;
    return { titles, rowsText };
}

function checkFile({ titles, rowsText }) {
    const missingTitles = REQUIRED_TITLES.filter((title) => !titles.includes(title));
    if (missingTitles.length) {
        throw badRequest(`첫 줄에 ${missingTitles.join(', ')} 제목이 없습니다. 첫 줄에 엑셀 제목을 넣고, 칸을 쉼표로 구분한 파일인지 확인해 주세요.`);
    }
    const repeatedTitle = titles.find((title, index) => COLUMN_BY_TITLE[title] && titles.indexOf(title) !== index);
    if (repeatedTitle) throw badRequest(`첫 줄에 ${repeatedTitle} 제목이 두 번 있습니다. 하나만 남겨 주세요.`);
    if (!rowsText.trim()) throw badRequest('제목 아래에 넣을 내용이 없습니다. 파일을 확인해 주세요.');
}

// ---------- LOAD DATA 문장 ----------
// 작업명 사이의 줄바꿈과 쉼표 앞뒤 공백을 쉼표 하나로 바꿈 (화면이 쉼표로 나눠 읽기 때문)
function columnValue(column, variable) {
    if (!JOB_LIST_COLUMNS.includes(column)) return `NULLIF(TRIM(${variable}), '')`;
    return `NULLIF(TRIM(BOTH ',' FROM REGEXP_REPLACE(TRIM(${variable}), '[[:space:]]*[,\\n][,[:space:]]*', ',')), '')`;
}

// 파일의 칸을 @c0, @c1 … 로 받은 뒤, 아는 제목의 칸만 테이블에 넣음
function buildLoadSql(titles) {
    const variables = titles.map((_, index) => `@c${index}`);
    const assignments = titles
        .map((title, index) => ({ column: COLUMN_BY_TITLE[title], variable: variables[index] }))
        .filter(({ column }) => column)
        .map(({ column, variable }) => `${column} = ${columnValue(column, variable)}`);
    return `LOAD DATA LOCAL INFILE 'batch_job_flow.dat' REPLACE INTO TABLE batch_job_flow
        CHARACTER SET utf8mb4
        FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"' ESCAPED BY ''
        LINES TERMINATED BY '\\n'
        (${variables.join(', ')})
        SET ${assignments.join(', ')}`;
}

function* splitForSending(rowsBuffer) {
    for (let start = 0; start < rowsBuffer.length; start += SEND_SIZE) {
        yield rowsBuffer.subarray(start, start + SEND_SIZE);
    }
}

// ---------- 넣기 ----------
async function countRows(connection) {
    const [row] = await connection.query('SELECT COUNT(*) AS rowCount FROM batch_job_flow');
    return row.rowCount;
}

// DB 메시지 예: Data too long for column 'job_desc' at row 2
function rowError(errorNumber, dbMessage) {
    const [, rowNumber] = dbMessage.match(/row (\d+)/i) ?? [];
    const [, column] = dbMessage.match(/column '(\w+)'/i) ?? [];
    const title = Object.keys(COLUMN_BY_TITLE).find((name) => COLUMN_BY_TITLE[name] === column);
    const place = [rowNumber && `제목 아래 ${rowNumber}번째 줄`, title && `${title} 칸`].filter(Boolean).join(', ');
    return badRequest(`파일에 맞지 않는 줄이 있어 아무것도 넣지 않았습니다. ${place ? `${place}: ` : ''}${ROW_PROBLEMS[errorNumber] ?? dbMessage}`);
}

async function runLoad(connection, { titles, rowsText }) {
    try {
        return await connection.query({
            sql: buildLoadSql(titles),
            infileStreamFactory: () => Readable.from(splitForSending(Buffer.from(rowsText, 'utf8'))),
        });
    } catch (error) {
        throw ROW_PROBLEMS[error.errno] ? rowError(error.errno, error.sqlMessage) : error;
    }
}

// DB 설정에 따라 너무 긴 값을 잘라 넣고 경고만 남기기도 함. 그래서 경고도 오류로 보고 취소시킴
async function stopOnWarnings(connection) {
    const [warning] = await connection.query('SHOW WARNINGS');
    if (warning) throw rowError(warning.Code, warning.Message);
}

async function loadRows(connection, file) {
    const countBefore = await countRows(connection);
    const loaded = await runLoad(connection, file);
    await stopOnWarnings(connection);
    const addedCount = (await countRows(connection)) - countBefore;
    // 새 줄은 1, 바뀐 줄은 지우고 넣어서 2 로 세어짐
    return { addedCount, replacedCount: (loaded.affectedRows - addedCount) / 2 };
}

async function uploadFile(fileBuffer) {
    const file = splitFile(fileBuffer);
    checkFile(file);
    const connection = await openLoadDataConnection();
    try {
        await connection.beginTransaction();
        const counts = await loadRows(connection, file);
        await connection.commit();
        return { ...counts, ignoredTitles: file.titles.filter((title) => title && !COLUMN_BY_TITLE[title]) };
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        await connection.end();
    }
}

export default { uploadFile };
