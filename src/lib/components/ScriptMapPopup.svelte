<script lang="ts">
  // =============================================================
  // ScriptMapPopup.svelte — 선행·후행 그림만 화면 가득 보여주는 팝업
  //   사용처: ../BatchChainNeighbor.svelte (가운데 상자 밑의 "자세히" 버튼)
  //   그림은 원래 화면과 같은 것을 씀. 그래서 원래 화면에서 펼친 줄이 그대로 보이고, 여기서도 눌러서 펼칠 수 있음
  //   닫기: × 버튼이나 Esc 키
  // =============================================================
  import ScriptNeighborMap from "./ScriptNeighborMap.svelte";
  import type { Columns, NeighborResult, Side } from "./scriptNeighbor";

  export let result: NeighborResult;
  export let columns: Columns;
  export let errorMessage: string;
  export let onToggle: (side: Side, columnIndex: number, jobId: string) => void;
  export let onOpenSource: (jobId: string) => void;
  export let onClose: () => void;

  // 팝업이 열리면 키보드 위치를 닫기 버튼으로 옮김. 뒤에 가려진 화면이 눌리지 않게 하려는 것
  function focusOnOpen(element: HTMLElement) {
    element.focus();
  }
</script>

<svelte:window on:keydown={(event) => event.key === "Escape" && onClose()} />

<div class="pop-overlay">
  <section class="pop" role="dialog" aria-modal="true" aria-labelledby="script-map-title">
    <header>
      <h2 id="script-map-title">{result.jobId}<small>선행 · 후행</small></h2>
      <button type="button" class="pop-close" aria-label="닫기" use:focusOnOpen on:click={onClose}>×</button>
    </header>
    {#if errorMessage}<p class="pop-alert" role="alert">{errorMessage}</p>{/if}
    <div class="map-area"><ScriptNeighborMap {result} {columns} {onToggle} {onOpenSource} /></div>
  </section>
</div>

<style>
  /* popup.css 의 팝업을 화면 가득 채움 */
  .pop-overlay { padding: 0; }
  .pop.pop { max-width: none; height: 100%; max-height: none; border-radius: 0; }
  .map-area { position: relative; display: flex; flex: 1; min-height: 0; overflow: auto; }
</style>
