<script lang="ts">
  // =============================================================
  // BatchChainList.svelte — 배치 체인 실행순서 조회 (배치작업 > 배치체인)
  //   이 파일에는 배치체인 화면에만 있는 것(기본 정렬, 수정일자, 스텝 모양, 복사 텍스트)만 둡니다.
  //   조회조건·목록·페이지 이동은 components/BatchChainLayout.svelte (파일흐름 화면과 공통)
  //   서버: GET /batchchain (servers/model/tbatchChain.js)
  // =============================================================
  import BatchChainLayout from "./components/BatchChainLayout.svelte";
  import { formatDate, SORT_OPTIONS } from "./components/batchChain";
  import type { BaseStep } from "./components/batchChain";

  type Step = BaseStep & { updDt: string };
  type ChainRow = { chainId: string; stepCnt: number; updDt: string; steps: Step[] };

  // 사용여부 조건이 걸려 있으면 그 조건에 맞는 스텝만 (전체 스텝은 '자세히'에서)
  const toSteps = (row: ChainRow, useYn: string): Step[] => (useYn ? row.steps.filter((step) => step.useYn === useYn) : row.steps);

  // 예: CHAIN-001  mccvdm18.sh -> mccvdm61.sh
  const toCopyText = (row: ChainRow, steps: Step[]) => `${row.chainId}\t${steps.map((step) => step.jobId).join(" -> ")}`;

  // 스텝에 마우스를 올리면 보이는 설명
  function stepTitle(step: Step, index: number): string {
    const unused = step.useYn === "N" ? " · 미사용" : "";
    const source = step.collected ? "" : "\n수집된 소스 없음";
    return `${index + 1}. ${step.jobId} (seq ${step.stepSeq}${unused}) · 수정 ${formatDate(step.updDt)}${source}`;
  }
</script>

<BatchChainLayout
  title="배치체인"
  guide="스크립트를 실행 순서대로 보여줍니다. 회색은 소스 미수집"
  endpoint="/batchchain"
  failMessage="배치 체인 목록 조회에 실패했습니다."
  sortOptions={SORT_OPTIONS}
  defaultSort="upd:desc"
  numberedPager
  {toSteps}
  {toCopyText}
>
  {#snippet meta(row: ChainRow)}{row.stepCnt}스텝 · {formatDate(row.updDt)}{/snippet}

  {#snippet stepItem(step: Step, index: number, matched: boolean)}
    {#if index > 0}<span class="bc-arrow">→</span>{/if}
    <div
      class="bc-step"
      class:has-source={step.collected}
      class:is-unused={step.useYn === "N"}
      class:is-match={matched}
      title={stepTitle(step, index)}
    >{step.jobId}</div>
  {/snippet}
</BatchChainLayout>
