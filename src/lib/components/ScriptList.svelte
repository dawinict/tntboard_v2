<script lang="ts">
  // =============================================================
  // ScriptList.svelte — 배치 선후행 화면 왼쪽의 작업 목록. 누르면 그 작업의 선행·후행을 그림
  //   사용처: ../BatchChainNeighbor.svelte
  // =============================================================
  import type { ScriptResult } from "./scriptNeighbor";

  export let result: ScriptResult;
  export let selectedJobId: string;
  export let onSelect: (jobId: string) => void;
</script>

<div class="list">
  <h2>작업 목록 <b>{result.scripts.length}개{result.hasMore ? " 이상" : ""}</b></h2>
  <ul>
    {#each result.scripts as script (script.jobId)}
      <li>
        <button type="button" aria-pressed={script.jobId === selectedJobId} title={`${script.jobId}\n${script.jobDesc}`} on:click={() => onSelect(script.jobId)}>
          <b>{script.jobId}</b>
          <span>{script.appCd || "–"}</span>
          <span class="desc">{script.jobDesc || "–"}</span>
        </button>
      </li>
    {:else}
      <li class="none">조건에 맞는 작업이 없습니다.</li>
    {/each}
    {#if result.hasMore}<li class="none">여기까지만 보입니다. 조회조건으로 좁혀 주세요.</li>{/if}
  </ul>
</div>

<style>
  .list { display: flex; flex-direction: column; min-height: 0; border-radius: 12px; background: rgb(var(--c-inset)); }
  h2 { flex: none; padding: 10px 14px 6px; font-size: var(--f-label); font-weight: 600; color: rgb(var(--c-ink3)); }
  h2 b { color: rgb(var(--c-ink)); }
  ul { flex: 1; min-height: 0; overflow-y: auto; padding: 0 6px 6px; }
  button { display: grid; grid-template-columns: minmax(0, 1fr) 36px; gap: 0 6px; align-items: center; width: 100%; padding: 5px 8px; border-radius: 8px; font-size: var(--f-label); text-align: right; color: rgb(var(--c-ink3)); }
  button b { overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: rgb(var(--c-ink2)); }
  button:hover { background: rgb(var(--c-row-hover)); }
  button[aria-pressed="true"] { background: rgb(var(--c-blue-bg)); }
  button[aria-pressed="true"] b { color: rgb(var(--c-blue)); }
  .desc { grid-column: 1 / -1; overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
  .none { padding: 12px 8px; font-size: var(--f-label); color: rgb(var(--c-ink3)); }
</style>
