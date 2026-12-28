// =============================================================
// runHistory.ts — 스크립트 실행 이력 화면에서 쓰는 타입과 계산
//   사용처: ../ScriptRunHistory.svelte
// =============================================================
import { isSecret } from "../execScriptRules.js";

/** 서버가 한 번에 돌려주는 최대 건수 (servers/model/texecScript.js listRuns 의 limit 과 같은 값) */
export const MAX_ROWS = 100;
const HIDDEN = '"●●●●●●"'; // 비밀번호 같은 값 대신 보여줄 글자

export type Status = "RUNNING" | "SUCCESS" | "FAIL";
export type Script = { id: number; shell_nm: string };
export type RunRow = {
  run_id: number;
  script_id: number;
  shell_nm: string;
  block_key: string;
  command: string;
  status: Status;
  exit_code: number | null;
  run_user: string;
  start_dt: string;
  end_dt: string | null;
};
export type RunDetail = RunRow & { output: string };

export const STATUS_TEXT: Record<Status, string> = { RUNNING: "실행 중", SUCCESS: "성공", FAIL: "실패" };
export const STATUS_CLASS: Record<Status, string> = { RUNNING: "is-running", SUCCESS: "is-success", FAIL: "is-fail" };

/** 업무코드 없이 실행한 것은 DB 에 '-' 로 저장됩니다. */
export const blockName = (row: RunRow) => (row.block_key === "-" ? "" : row.block_key);

/** 걸린 시간: "3초", "2분 5초", "1시간 2분". 아직 끝나지 않았으면 빈 글자 */
export function elapsedText(row: RunRow): string {
  if (!row.end_dt) return "";
  const toMs = (dateText: string) => new Date(dateText.replace(" ", "T")).getTime();
  const seconds = Math.max(0, Math.round((toMs(row.end_dt) - toMs(row.start_dt)) / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds}초`;
  if (minutes < 60) return `${minutes}분 ${seconds % 60}초`;
  return `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`;
}

/**
 * 저장된 명령어에서 비밀번호 같은 값을 가립니다.
 * 명령어는 [파일 "값1" "값2"] 모양이고, 값의 순서는 파라메터 순서(paramTypes)와 같습니다.
 */
export function hideSecrets(command: string, paramTypes: string[]): string {
  if (!paramTypes.some(isSecret)) return command;
  const argStart = command.indexOf(' "');
  if (argStart < 0) return command;
  const file = command.slice(0, argStart);
  const args = command.slice(argStart + 1).match(/"[^"]*"/g) ?? [];
  // 실행한 뒤에 파라메터가 바뀌었으면 어느 값이 비밀번호인지 알 수 없으므로 모두 가립니다.
  if (args.length !== paramTypes.length) return `${file} ${HIDDEN}`;
  return [file, ...args.map((arg, i) => (isSecret(paramTypes[i]) ? HIDDEN : arg))].join(" ");
}

/** 진행률처럼 같은 줄을 덮어쓰는 출력(\r)은 마지막 내용만 보여줍니다. (터미널과 같은 모습) */
export function screenText(output: string): string {
  const lastPart = (line: string) => line.replace(/\r$/, "").split("\r").pop();
  return output.split("\n").map(lastPart).join("\n");
}
