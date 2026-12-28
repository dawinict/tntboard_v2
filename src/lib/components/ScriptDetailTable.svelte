<script lang="ts">
  // =============================================================
  // ScriptDetailTable.svelte — 고른 작업과 그 선행·후행 작업의 상세 정보 표
  //   사용처: ../BatchChainNeighbor.svelte
  //   열을 넣거나 빼려면 아래 COLUMNS 만 고치면 됩니다.
  // =============================================================
  import { NO_DETAIL } from "./scriptNeighbor";
  import type { JobDetail, NeighborResult } from "./scriptNeighbor";

  export let result: NeighborResult;

  const COLUMNS: { label: string; field: keyof JobDetail }[] = [
    { label: "작업내용", field: "jobDesc" },
    { label: "코드", field: "appCd" },
    { label: "자동화/수시", field: "autoDiv" },
    { label: "병렬수행", field: "parallelYn" },
    { label: "주기", field: "jobCycle" },
    { label: "기준일", field: "baseDay" },
    { label: "작업위치", field: "jobPath" },
    { label: "파라메터", field: "execParam" },
    { label: "온라인영향", field: "onlineYn" },
    { label: "대외전송", field: "externalYn" },
    { label: "수행시스템", field: "systemId" },
    { label: "시스템명", field: "systemName" },
  ];

  $: rows = [
    { group: "선택", ...result },
    ...result.prev.map((job) => ({ group: "선행", ...job })),
    ...result.next.map((job) => ({ group: "후행", ...job })),
  ];
</script>

<table>
  <thead>
    <tr><th>구분</th><th>작업명</th>{#each COLUMNS as column}<th>{column.label}</th>{/each}</tr>
  </thead>
  <tbody>
    {#each rows as row (`${row.group}:${row.jobId}`)}
      <tr class:is-current={row.group === "선택"}>
        <td>{row.group}</td>
        <td><b>{row.jobId}</b></td>
        {#if row.detail}
          {#each COLUMNS as column}<td>{row.detail[column.field] || "–"}</td>{/each}
        {:else}
          <td class="none">{NO_DETAIL}</td>
          {#each COLUMNS.slice(1) as _}<td class="none">–</td>{/each}
        {/if}
      </tr>
    {/each}
  </tbody>
</table>

<style>
  table { width: 100%; color: rgb(var(--c-ink2)); }
  th { position: sticky; top: 0; z-index: 1; background: rgb(var(--c-head)); text-align: left; font-weight: 600; color: rgb(var(--c-ink3)); }
  /* theme.css 의 표보다 글씨와 줄 높이를 작게 해서 한눈에 많이 보이게 함 */
  table :is(th, td) { padding-block: 5px !important; font-size: var(--f-label) !important; white-space: nowrap; }
  td { border-top: 1px solid rgb(var(--c-line)); }
  td b { font-weight: 600; color: rgb(var(--c-ink)); }
  .is-current td { background: rgb(var(--c-blue-bg)); }
  .is-current b { color: rgb(var(--c-blue)); }
  .none { color: rgb(var(--c-ink3)); }
</style>
