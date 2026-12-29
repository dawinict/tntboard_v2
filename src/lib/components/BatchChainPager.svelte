<script lang="ts">
  // =============================================================
  // BatchChainPager.svelte — 배치체인 / 배치체인 파일흐름 화면의 페이지 이동 영역 (맨 아래)
  //   사용처: BatchChainLayout.svelte
  // =============================================================
  import { buildPageItems } from "./batchChain";

  export let page: number;
  export let size: number;
  export let total: number; // 조건에 맞는 전체 체인 수
  export let rowCount: number; // 지금 화면에 보이는 체인 수
  export let numbered = false; // true: 1 2 3 … 9 번호 버튼 / false: "1 / 9"
  export let hasMore = false; // true: total 보다 더 있을 수 있음 ("총 N개 이상")
  /** 다른 페이지로 이동할 때 부르는 함수 */
  export let onMove: (nextPage: number) => void;

  $: totalPages = Math.max(1, Math.ceil(total / size));
  $: firstNo = total ? (page - 1) * size + 1 : 0;
  $: lastNo = rowCount ? firstNo + rowCount - 1 : 0;

  function move(nextPage: number) {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    onMove(nextPage);
  }
</script>

<footer class="bc-pager">
  <span>{firstNo}–{lastNo} / 총 {total}개{hasMore ? " 이상" : ""}</span>
  <div>
    <button type="button" disabled={page === 1} on:click={() => move(1)} aria-label="처음">«</button>
    <button type="button" disabled={page === 1} on:click={() => move(page - 1)} aria-label="이전">‹</button>
    {#if numbered}
      {#each buildPageItems(page, totalPages) as pageNo}
        {#if pageNo === null}
          <span>…</span>
        {:else}
          <button type="button" aria-current={pageNo === page ? "page" : undefined} on:click={() => move(pageNo)}>{pageNo}</button>
        {/if}
      {/each}
    {:else}
      <span>{page} / {totalPages}</span>
    {/if}
    <button type="button" disabled={page === totalPages} on:click={() => move(page + 1)} aria-label="다음">›</button>
    <button type="button" disabled={page === totalPages} on:click={() => move(totalPages)} aria-label="마지막">»</button>
  </div>
</footer>
