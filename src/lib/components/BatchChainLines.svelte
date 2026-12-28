<script lang="ts">
  // =============================================================
  // BatchChainLines.svelte — 배치체인 파일흐름의 연결선 (앞 스텝의 출력 파일 → 다음 스텝의 입력 파일)
  //   사용처: BatchChainFlow.svelte. 스텝 상자들이 들어 있는 bc-flow 안에 놓습니다.
  //   화면에 그려진 상자와 파일의 위치를 재서 그 위에 선을 그립니다. 이어진 파일이 없으면 상자끼리 회색 선으로 잇습니다.
  //   선 모양 계산: linkPaths.ts / 색: linkColors.ts
  // =============================================================
  import { onMount } from "svelte";
  import { linkColorStyle } from "./linkColors";
  import { arrowPath, directPath, turnPath } from "./linkPaths";
  import type { Turn } from "./linkPaths";

  type Line = { path: string; arrow: string; linkNumber: number }; // linkNumber 0 = 이어진 파일 없음 (회색)
  type Pair = { from: Element; to: Element; linkNumber: number };
  type TurnPlace = Pick<Turn, "right" | "left" | "middle">;
  type Row = { top: number; bottom: number }; // 상자가 놓인 줄의 위·아래 끝

  const middleOf = (rect: DOMRect) => (rect.top + rect.bottom) / 2;

  let svg: SVGSVGElement;
  let lines: Line[] = [];

  // 앞뒤 상자에서 연결 번호가 같은 출력·입력 파일을 짝지음
  function findPairs(prev: Element, next: Element): Pair[] {
    const pairs: Pair[] = [];
    for (const output of prev.querySelectorAll<HTMLElement>("[data-link-out]")) {
      const linkNumber = output.dataset.linkOut;
      const input = next.querySelector(`[data-link-in="${linkNumber}"]`);
      if (input) pairs.push({ from: output, to: input, linkNumber: Number(linkNumber) });
    }
    return pairs.length ? pairs : [{ from: prev, to: next, linkNumber: 0 }];
  }

  // 상자마다 자기가 놓인 줄을 알려줌. 앞 상자보다 왼쪽에서 시작하면 새 줄
  function findRows(boxes: DOMRect[]): Row[] {
    const rows: Row[] = [];
    boxes.forEach((box, index) => {
      const isNewRow = index === 0 || box.left <= boxes[index - 1].left;
      const row = isNewRow ? { top: box.top, bottom: box.bottom } : rows[index - 1];
      row.top = Math.min(row.top, box.top);
      row.bottom = Math.max(row.bottom, box.bottom);
      rows.push(row);
    });
    return rows;
  }

  /** 스텝 하나와 바로 앞 스텝을 잇는 선들. turn 은 줄이 바뀔 때만 있음 */
  function makeLines(pairs: Pair[], origin: DOMRect, turn: TurnPlace | null): Line[] {
    return pairs.map(({ from, to, linkNumber }, order) => {
      const fromRect = from.getBoundingClientRect();
      const toRect = to.getBoundingClientRect();
      const start = { x: fromRect.right - origin.left, y: middleOf(fromRect) - origin.top };
      const end = { x: toRect.left - origin.left, y: middleOf(toRect) - origin.top };
      const path = turn ? turnPath(start, end, { ...turn, order, count: pairs.length }) : directPath(start, end);
      return { path, arrow: arrowPath(end), linkNumber };
    });
  }

  function draw() {
    const flow = svg.parentElement as HTMLElement;
    const origin = svg.getBoundingClientRect(); // 선의 좌표는 이 왼쪽 위 모서리부터 잼
    const steps = [...flow.querySelectorAll(".bc-step")];
    const boxes = steps.map((step) => step.getBoundingClientRect());
    const rows = findRows(boxes);

    function findTurn(index: number): TurnPlace | null {
      if (rows[index - 1] === rows[index]) return null;
      const middle = (rows[index - 1].bottom + rows[index].top) / 2 - origin.top;
      return { right: boxes[index - 1].right - origin.left, left: boxes[index].left - origin.left, middle };
    }
    lines = steps.flatMap((step, index) => (index === 0 ? [] : makeLines(findPairs(steps[index - 1], step), origin, findTurn(index))));
  }

  // 창 크기가 바뀌거나, '더 보기'로 상자가 늘거나, 글꼴이 늦게 도착하면 위치가 달라지므로 다시 그림
  onMount(() => {
    const flow = svg.parentElement as HTMLElement;
    const resizeObserver = new ResizeObserver(draw); // 처음 한 번은 바로 불림
    const stepObserver = new MutationObserver(draw);
    resizeObserver.observe(flow);
    stepObserver.observe(flow, { childList: true });
    document.fonts.ready.then(() => svg && draw());
    return () => {
      resizeObserver.disconnect();
      stepObserver.disconnect();
    };
  });
</script>

<svg class="bc-lines" bind:this={svg} aria-hidden="true">
  {#each lines as line}
    <g class:is-linked={line.linkNumber} style={line.linkNumber ? linkColorStyle(line.linkNumber) : undefined}>
      <path d={line.path} /><path d={line.arrow} />
    </g>
  {/each}
</svg>
