<script lang="ts">
  // =============================================================
  // ScriptNeighborMap.svelte — 선행(왼쪽) → 선택한 작업(가운데) → 후행(오른쪽) 그림
  //   사용처: ../BatchChainNeighbor.svelte, ScriptMapPopup.svelte
  //   왼쪽 작업을 누르면 그 선행이, 오른쪽 작업을 누르면 그 후행이 바깥쪽에 한 줄 더 펼쳐집니다.
  //   상자 1칸의 높이가 모두 같아서, 선의 위치는 화면을 재지 않고 "몇 번째 칸인지"로 계산합니다.
  //   상자 높이와 선 너비는 맨 아래 style 의 --row, --gap 에서 바꿉니다.
  // =============================================================
  import { NO_DETAIL } from "./scriptNeighbor";
  import type { Column, Columns, Neighbor, NeighborResult, Side } from "./scriptNeighbor";

  export let result: NeighborResult; // 선택한 작업
  export let columns: Columns;
  export let onToggle: (side: Side, columnIndex: number, jobId: string) => void;
  export let onOpenSource: (jobId: string) => void; // 상자 안의 돋보기
  export let onOpenDetail: (() => void) | null = null; // 가운데 상자 밑의 "자세히" 버튼. null 이면 버튼이 없음 (팝업 안)

  const CENTER = 50; // 선 좌표는 0~100 (%). 선택한 작업은 항상 한가운데
  const SIDE_NAMES: Record<Side, string> = { prev: "선행", next: "후행" };

  $: jobId = result.jobId;
  $: rowCount = Math.max(1, ...[...columns.prev, ...columns.next].map((column) => column.neighbors.length));

  // 아래 함수들은 columns 를 직접 읽지 않고 인자로 받음. 그래야 columns 가 바뀔 때 Svelte 가 그림을 다시 그림
  // 상자의 세로 가운데 위치(%). 개수가 적은 줄은 위아래 가운데로 모음
  function rowMiddle(index: number, count: number, rows: number): number {
    const emptyRowsAbove = (rows - count) / 2;
    return ((emptyRowsAbove + index + 0.5) / rows) * 100;
  }

  // 이 줄을 펼친 상자의 위치. 첫 줄은 선택한 작업에서 펼쳐짐
  function parentMiddle(sideColumns: Column[], columnIndex: number, rows: number): number {
    if (columnIndex === 0) return CENTER;
    const { neighbors, openedJobId } = sideColumns[columnIndex - 1];
    const parentIndex = neighbors.findIndex((neighbor) => neighbor.jobId === openedJobId);
    return rowMiddle(parentIndex, neighbors.length, rows);
  }

  function curve(fromY: number, toY: number): string {
    return `M0 ${fromY}C50 ${fromY} 50 ${toY} 100 ${toY}`;
  }

  // 실행 순서가 왼쪽 → 오른쪽이므로, 앞쪽 줄은 상자에서 시작하고 뒤쪽 줄은 상자에서 끝남
  function linePaths(sideColumns: Column[], side: Side, columnIndex: number, rows: number): string[] {
    const parentY = parentMiddle(sideColumns, columnIndex, rows);
    const { neighbors } = sideColumns[columnIndex];
    return neighbors.map((_, index) => {
      const boxY = rowMiddle(index, neighbors.length, rows);
      return side === "prev" ? curve(boxY, parentY) : curve(parentY, boxY);
    });
  }

  // 선이 들어오는 상자인지. 뒤쪽은 모두, 선행은 눌러서 그 선행이 나온 상자만
  function hasArrow(sideColumns: Column[], side: Side, columnIndex: number, boxJobId: string): boolean {
    if (side === "next") return true;
    const isOpened = sideColumns[columnIndex].openedJobId === boxJobId;
    return isOpened && sideColumns[columnIndex + 1]?.neighbors.length > 0;
  }

  // 그림을 감싼 스크롤 영역만 움직임. 위아래는 항상 가운데(모든 줄이 가운데로 모여 있음)
  function scrollArea(element: HTMLElement, left: number) {
    const area = element.closest(".map")!.parentElement!;
    area.scrollTo({ left, top: (area.scrollHeight - area.clientHeight) / 2 });
  }

  // 눌러서 새로 나온 줄은 항상 맨 끝이므로 왼쪽 끝이나 오른쪽 끝으로 스크롤
  function showColumn(element: HTMLElement, place: { side: Side; columnIndex: number }) {
    if (place.columnIndex === 0) return;
    scrollArea(element, place.side === "prev" ? 0 : Number.MAX_SAFE_INTEGER);
  }

  // 선택한 작업을 스크롤 영역의 가운데로
  function showCenter(element: HTMLElement) {
    const area = element.closest(".map")!.parentElement!;
    scrollArea(element, element.offsetLeft - (area.clientWidth - element.offsetWidth) / 2);
  }

  function boxTitle(side: Side, neighbor: Neighbor): string {
    return `${neighbor.jobId}\n${neighbor.detail?.jobDesc || NO_DETAIL}\n누르면 ${SIDE_NAMES[side]}을 펼치거나 접습니다.`;
  }

  // 줄을 펼친 작업이 바뀌면 다른 줄로 봄 (새로 그리고 스크롤하도록)
  const columnKey = (sideColumns: Column[], columnIndex: number) => `${columnIndex}:${sideColumns[columnIndex - 1]?.openedJobId ?? jobId}`;
</script>

{#snippet lines(side: Side, columnIndex: number)}
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {#each linePaths(columns[side], side, columnIndex, rowCount) as path}<path d={path} />{/each}
  </svg>
{/snippet}

<!-- 상자도 버튼이라 그 안에 버튼을 넣을 수 없어서, 상자 옆에 두고 상자 위로 겹쳐 놓음 -->
{#snippet sourceButton(boxJobId: string)}
  <button type="button" class="source" title="소스보기" aria-label={`${boxJobId} 소스보기`} on:click={() => onOpenSource(boxJobId)}>
    <svg class="lens" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
  </button>
{/snippet}

{#snippet boxes(side: Side, columnIndex: number)}
  {@const column = columns[side][columnIndex]}
  <div class="column" use:showColumn={{ side, columnIndex }}>
    <h2>{SIDE_NAMES[side]} {column.neighbors.length}개</h2>
    <div class="cells">
      {#each column.neighbors as neighbor (neighbor.jobId)}
        {@const isOpened = column.openedJobId === neighbor.jobId}
        <div class="cell">
          <button
            type="button"
            class="box"
            class:is-opened={isOpened}
            class:has-arrow={hasArrow(columns[side], side, columnIndex, neighbor.jobId)}
            aria-expanded={isOpened}
            title={boxTitle(side, neighbor)}
            on:click={() => onToggle(side, columnIndex, neighbor.jobId)}
          ><b>{neighbor.jobId}</b><small>{neighbor.detail?.jobDesc || NO_DETAIL}</small></button>
          {@render sourceButton(neighbor.jobId)}
        </div>
      {:else}
        <p class="none">{SIDE_NAMES[side]} 없음</p>
      {/each}
    </div>
  </div>
{/snippet}

<div class="map" style="--rows: {rowCount}">
  <!-- 앞쪽은 먼 줄이 왼쪽에 오도록 거꾸로 그림 -->
  {#each columns.prev.map((_, index) => index).reverse() as columnIndex (columnKey(columns.prev, columnIndex))}
    {@render boxes("prev", columnIndex)}
    {@render lines("prev", columnIndex)}
  {/each}

  {#key jobId}
    <div class="column" use:showCenter>
      <h2>선택한 작업</h2>
      <div class="cells">
        <div class="cell">
          <div class="box is-center" class:has-arrow={columns.prev[0].neighbors.length} title={jobId}><b>{jobId}</b><small>{result.detail?.jobDesc || NO_DETAIL}</small></div>
          {@render sourceButton(jobId)}
          {#if onOpenDetail}<button type="button" class="more" title="그림만 전체화면으로 보기" on:click={onOpenDetail}>자세히</button>{/if}
        </div>
      </div>
    </div>
  {/key}

  {#each columns.next as _, columnIndex (columnKey(columns.next, columnIndex))}
    {@render lines("next", columnIndex)}
    {@render boxes("next", columnIndex)}
  {/each}
</div>

<style>
  .map {
    --row: 58px; /* 상자 1칸의 높이 (상자 사이 간격 포함) */
    --gap: 56px; /* 선이 지나가는 너비 */
    --head: 24px; /* '선행 3개' 제목의 높이 */
    display: flex;
    margin: auto;
    padding: 10px 16px 40px; /* 아래쪽은 버튼이 들어갈 자리 */
  }
  .column { flex: none; width: 250px; }
  h2 { height: var(--head); text-align: center; font-size: var(--f-label); font-weight: 600; color: rgb(var(--c-ink3)); }
  .cells { display: flex; flex-direction: column; justify-content: center; height: calc(var(--row) * var(--rows)); }
  .cell { position: relative; display: flex; flex: none; align-items: center; height: var(--row); }
  .box { position: relative; width: 100%; padding: 4px 36px 4px 10px; /* 오른쪽은 돋보기 자리 */ border-radius: 10px; background: rgb(var(--c-button)); color: rgb(var(--c-ink)); text-align: center; line-height: 1.4; }
  button.box:hover { background: rgb(var(--c-button-hover)); }
  .box b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--f-body); font-weight: 600; }
  .box small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--f-label); color: rgb(var(--c-ink3)); }
  .box.is-opened { box-shadow: inset 0 0 0 2px rgb(var(--c-blue)); }
  .box.is-center { background: rgb(var(--c-blue-bg)); box-shadow: inset 0 0 0 2px rgb(var(--c-blue)); }
  .box.is-center b { color: rgb(var(--c-blue)); }
  /* 상자 바로 밑에 띄움. 자리를 차지하면 가운데 상자가 선과 어긋남 */
  .more { position: absolute; top: 100%; left: 50%; padding: 3px 14px; border-radius: 8px; background: rgb(var(--c-blue-bg)); font-size: var(--f-label); font-weight: 600; color: rgb(var(--c-blue)); transform: translateX(-50%); }
  .more:hover { background: rgb(var(--c-button-hover)); }
  .source { position: absolute; top: 50%; right: 5px; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: rgb(var(--c-ink3)); transform: translateY(-50%); }
  .source:hover { background: rgb(var(--c-blue-bg)); color: rgb(var(--c-blue)); }
  /* 화살촉: 선이 들어오는 상자의 왼쪽 */
  .has-arrow::before { content: ""; position: absolute; top: 50%; right: 100%; border: 6px solid transparent; border-left-color: rgb(var(--c-ink3)); border-right-width: 0; transform: translateY(-50%); }
  .none { text-align: center; color: rgb(var(--c-ink3)); }
  svg:not(.lens) { flex: none; width: var(--gap); height: calc(var(--row) * var(--rows)); margin-top: var(--head); }
  svg:not(.lens) path { fill: none; stroke: rgb(var(--c-ink3)); stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  .lens { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
</style>
