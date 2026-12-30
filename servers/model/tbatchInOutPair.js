// =============================================================
// tbatchInOutPair.js — 배치IN/OUT파일흐름의 한 줄(앞 Job + 다음 Job) 만들기와 조건 검사
//
// DB 를 쓰지 않습니다. 검색조건의 규칙을 바꾸려면 이 파일의 isJobMatch, isFileMatch 를 고칩니다.
// =============================================================
import { toJobKey } from './tbatchChainCommon.js';

// 공백과 대소문자만 다른 파일명은 같은 파일로 봄
const toFileKey = (file) => file.trim().toLowerCase();

function findSameFiles(outFiles, inFiles) {
    const inKeys = new Set(inFiles.map(toFileKey));
    return outFiles.filter((file) => inKeys.has(toFileKey(file)));
}

// Job 에 소스명과 IN/OUT 파일을 붙임. 화면에 필요 없는 체인 정보는 뺌
function addFiles({ chainId, stepSeq, ...job }, files) {
    const { sourceNames, sourceSources, inFiles, outFiles, filePaths } = files.get(toJobKey(job.jobId));
    return {
        ...job,
        sourceName: sourceNames.join(', '),
        sourceSources: sourceSources ?? [],   // 소스명을 누르면 열 소스 (logId, name, ext)
        inFiles: [...inFiles].sort(), outFiles: [...outFiles].sort(), filePaths,
    };
}

/**
 * 이어진 Job 두 개 → 화면의 한 줄
 * sharedFiles: 앞 Job 의 OUT = 다음 Job 의 IN / reverseSharedFiles: 다음 Job 의 OUT = 앞 Job 의 IN
 */
export function toPair(leftJob, rightJob, files) {
    const left = addFiles(leftJob, files);
    const right = rightJob ? addFiles(rightJob, files) : null;
    return {
        chainId: leftJob.chainId,
        leftStepSeq: leftJob.stepSeq,
        rightStepSeq: rightJob?.stepSeq ?? null,
        sharedFiles: right ? findSameFiles(left.outFiles, right.inFiles) : [],
        reverseSharedFiles: right ? findSameFiles(right.outFiles, left.inFiles) : [],
        left,
        right,
    };
}

function isConnectionMatch(pair, connection) {
    const isConnected = pair.sharedFiles.length > 0 || pair.reverseSharedFiles.length > 0;
    if (connection === 'connected') return isConnected;
    // 미연결: 앞 Job 에 IN 과 OUT 이 다 있는데도 다음 Job 과 이어지지 않는 것
    if (connection === 'unconnected') return !isConnected && pair.left.inFiles.length > 0 && pair.left.outFiles.length > 0;
    return true;
}

const isSame = (value, text) => !text || value.toLowerCase() === text.toLowerCase();
const has = (value, text) => (value ?? '').toLowerCase().includes(text.toLowerCase());

// 검색조건은 앞 Job 이나 다음 Job 중 하나가 맞으면 됨. 비어 있는 조건은 검사하지 않음
/** 부서·업무·Job명 검사 */
export function isJobMatch(jobs, { deptCd, bizCd, jobName }) {
    return jobs.some((job) => isSame(job.deptSeCd, deptCd))
        && jobs.some((job) => isSame(job.bizSeCd, bizCd))
        && jobs.some((job) => has(job.jobId, jobName) || has(job.jobName, jobName));
}

/** 연결상태·소스명·파일명 검사 */
export function isFileMatch(pair, { connection, sourceName, inFile, outFile }) {
    const jobs = pair.right ? [pair.left, pair.right] : [pair.left];
    return isConnectionMatch(pair, connection)
        && jobs.some((job) => has(job.sourceName, sourceName))
        && (!inFile || jobs.some((job) => job.inFiles.some((file) => has(file, inFile))))
        && (!outFile || jobs.some((job) => job.outFiles.some((file) => has(file, outFile))));
}
