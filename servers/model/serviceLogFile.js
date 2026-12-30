// =============================================================
// serviceLogFile.js — 서비스 요청 로그를 파일에 쓰고, 오래된 파일을 지움
//   하루에 파일 1개(service_2026-12-29.log), 한 줄에 요청 1건(JSON)입니다.
//   조회를 느리게 하지 않도록 모았다가 한꺼번에 쓰고, DB 는 쓰지 않습니다.
//   파일에 쓰지 못해도 서비스는 멈추지 않습니다.
// =============================================================
import fs from 'node:fs';
import path from 'node:path';
import { KEEP_DAYS, LOG_FOLDER, MAX_WAITING, WRITE_DELAY, timeText } from './serviceLogRules.js';

const FILE_NAME = /^service_(\d{4}-\d{2}-\d{2})\.log$/;

let waiting = [];       // 아직 파일에 쓰지 않은 로그
let isWriting = false;
let timer = null;
let cleanedDay = '';    // 오래된 파일을 마지막으로 정리한 날

const filePath = (day) => path.join(LOG_FOLDER, `service_${day}.log`);

/** 로그 파일 목록 [{ day, file }], 최근 날짜부터 */
export async function listLogFiles() {
    const names = await fs.promises.readdir(LOG_FOLDER).catch(() => []);
    const days = names.map((name) => FILE_NAME.exec(name)?.[1]).filter(Boolean);
    return days.sort().reverse().map((day) => ({ day, file: filePath(day) }));
}

async function removeOldFiles() {
    const today = timeText(new Date()).slice(0, 10);
    if (cleanedDay === today) return;
    cleanedDay = today;
    const oldest = new Date();
    oldest.setDate(oldest.getDate() - KEEP_DAYS);
    const oldestDay = timeText(oldest).slice(0, 10);
    const oldFiles = (await listLogFiles()).filter(({ day }) => day < oldestDay);
    await Promise.all(oldFiles.map(({ file }) => fs.promises.rm(file, { force: true })));
}

/** 로그를 날짜별 글로 묶음 { '2026-12-29': '줄\n줄\n' } */
function groupByDay(entries) {
    const textByDay = {};
    for (const entry of entries) {
        const day = entry.at.slice(0, 10);
        textByDay[day] = `${textByDay[day] ?? ''}${JSON.stringify(entry)}\n`;
    }
    return textByDay;
}

function planWrite() {
    if (timer || isWriting || waiting.length === 0) return;
    timer = setTimeout(writeWaiting, WRITE_DELAY);
    timer.unref();
}

/** 모아 둔 로그를 파일에 씀 */
export async function writeWaiting() {
    clearTimeout(timer);
    timer = null;
    if (isWriting) return;
    isWriting = true;
    const textByDay = groupByDay(waiting);
    waiting = [];
    try {
        await fs.promises.mkdir(LOG_FOLDER, { recursive: true });
        for (const [day, text] of Object.entries(textByDay)) await fs.promises.appendFile(filePath(day), text);
        await removeOldFiles();
    } catch (error) {
        console.error('서비스 로그를 파일에 쓰지 못했습니다:', error.message);
    } finally {
        isWriting = false;
        planWrite();
    }
}

/** 로그 1건 추가. 바로 돌아오고, 파일에는 잠시 뒤에 씀 */
export function addLog(entry) {
    if (waiting.length >= MAX_WAITING) return;
    waiting.push(entry);
    planWrite();
}

/** 서버가 꺼지기 직전에 남은 로그를 바로 씀 */
export function writeBeforeExit() {
    if (waiting.length === 0) return;
    const textByDay = groupByDay(waiting);
    waiting = [];
    try {
        fs.mkdirSync(LOG_FOLDER, { recursive: true });
        for (const [day, text] of Object.entries(textByDay)) fs.appendFileSync(filePath(day), text);
    } catch (error) {
        console.error('서비스 로그를 파일에 쓰지 못했습니다:', error.message);
    }
}
