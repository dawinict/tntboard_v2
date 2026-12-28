// =============================================================
// linkPaths.ts — 배치체인 파일흐름의 연결선 모양 계산
//   사용처: BatchChainLines.svelte
//   좌표를 받아 SVG 선 모양(d)을 돌려주는 것만 둡니다. 색과 굵기는 batchChain.css 에 있습니다.
// =============================================================

// ---------- 설정 (단위: 화면 픽셀) ----------
const ARROW_SIZE = 5; // 화살촉 크기
const SIDE_SPACE = 9; // 줄이 바뀔 때 상자 옆으로 나가는 거리. batchChain.css 의 has-lines 좌우 여백보다 작아야 함
const LANE_GAP = 4; // 줄이 바뀌는 선이 여러 개일 때 선 사이 간격
const MAX_SPREAD = 9; // 선이 아주 많아도 이 폭 안에 모음
const CORNER = 5; // 꺾이는 곳의 둥글기

export type Point = { x: number; y: number };
/** 아랫줄로 넘어가는 선이 지나갈 자리 */
export type Turn = {
  right: number; // 윗줄 마지막 상자의 오른쪽 끝
  left: number; // 아랫줄 첫 상자의 왼쪽 끝
  middle: number; // 윗줄과 아랫줄 사이의 가운데 높이
  order: number; // 같은 곳을 지나는 선 중 몇 번째인지 (0부터, 위쪽 파일이 먼저)
  count: number; // 같은 곳을 지나는 선의 수
};

/** 같은 줄: 출력에서 입력까지 부드러운 곡선 */
export function directPath(from: Point, to: Point): string {
  const half = (to.x - from.x) / 2;
  return `M${from.x} ${from.y}C${from.x + half} ${from.y} ${to.x - half} ${to.y} ${to.x} ${to.y}`;
}

/** 줄이 바뀔 때: 오른쪽으로 나가 두 줄 사이로 내려간 뒤, 왼쪽 끝까지 돌아와 입력으로 들어감 */
export function turnPath(from: Point, to: Point, turn: Turn): string {
  // 위쪽 파일의 선이 바깥에서 감싸야 선끼리 겹치지 않음
  const gap = turn.count > 1 ? Math.min(LANE_GAP, MAX_SPREAD / (turn.count - 1)) : 0;
  const outer = (turn.count - 1 - turn.order) * gap;
  const rightX = turn.right + SIDE_SPACE + outer;
  const laneY = turn.middle + outer - ((turn.count - 1) * gap) / 2;
  const leftX = turn.left - SIDE_SPACE - turn.order * gap;
  return roundedPath([from, { x: rightX, y: from.y }, { x: rightX, y: laneY }, { x: leftX, y: laneY }, { x: leftX, y: to.y }, to]);
}

/** 선 끝의 화살촉 (오른쪽을 향함) */
export function arrowPath(tip: Point): string {
  return `M${tip.x - ARROW_SIZE} ${tip.y - ARROW_SIZE}L${tip.x} ${tip.y}L${tip.x - ARROW_SIZE} ${tip.y + ARROW_SIZE}`;
}

// 꺾이는 점들을 둥근 모서리로 이음
function roundedPath(points: Point[]): string {
  const lines = [`M${points[0].x} ${points[0].y}`];
  for (let index = 1; index < points.length - 1; index++) {
    const corner = points[index];
    const before = pointToward(corner, points[index - 1]);
    const after = pointToward(corner, points[index + 1]);
    lines.push(`L${before.x} ${before.y}Q${corner.x} ${corner.y} ${after.x} ${after.y}`);
  }
  const last = points[points.length - 1];
  return `${lines.join("")}L${last.x} ${last.y}`;
}

// 모서리에서 다음 점 쪽으로 CORNER 만큼 간 점 (거리가 짧으면 절반까지만)
function pointToward(corner: Point, target: Point): Point {
  const distance = Math.hypot(target.x - corner.x, target.y - corner.y);
  if (distance === 0) return corner;
  const ratio = Math.min(CORNER, distance / 2) / distance;
  return { x: corner.x + (target.x - corner.x) * ratio, y: corner.y + (target.y - corner.y) * ratio };
}
