<script lang="ts">
  // =============================================================
  // BatchChainFlow.svelte — 배치체인 In/Out 파일흐름 (배치작업 > 배치체인 In/Out 파일흐름)
  //   이 파일에는 파일흐름 화면에만 있는 것(입력·출력 파일, 파일 연결 표시, 복사 텍스트)만 둡니다.
  //   조회조건·목록·페이지 이동은 components/BatchChainLayout.svelte (배치체인 화면과 공통)
  //   서버: GET /batchchain/flow (servers/model/tbatchChainFlow.js)
  //   입력·출력 파일은 스크립트(.sh)와 그 스크립트가 부르는 TS·C 소스 안의 파일을 모두 보여줌
  //   스텝에는 파일 이름만 보이고, 전체 경로는 마우스를 올리거나 '자세히'에서 확인
  // =============================================================
  import BatchChainLayout from "./components/BatchChainLayout.svelte";
  import BatchChainLines from "./components/BatchChainLines.svelte";
  import { SORT_OPTIONS } from "./components/batchChain";
  import type { BaseStep } from "./components/batchChain";
  import { linkColorStyle } from "./components/linkColors";

  /** filePaths: 환경변수 경로 → 절대경로 (env_code 에 있는 환경변수만) */
  type FlowStep = BaseStep & { inFiles: string[]; outFiles: string[]; filePaths?: Record<string, string> };
  type FlowRow = { chainId: string; stepCnt: number; flowText: string; steps: FlowStep[] };
  /** handoff: 앞 스텝에서 넘어온 파일, linkedIn/linkedOut: 앞뒤 스텝과 이어진 파일(fileKey), linkNumbers: 이어진 파일 → 연결 번호(1부터) */
  type LinkedStep = FlowStep & { handoff: string[]; linkedIn: Set<string>; linkedOut: Set<string>; linkNumbers: Map<string, number> };

  const fileKey = (file: string) => file.trim().toLowerCase();
  const baseName = (file: string) => file.split("/").pop() || file;

  // 앞 스텝의 출력 == 다음 스텝의 입력인 파일을 "연결 파일"로 보고, 연결마다 다른 색으로 표시
  function toSteps(row: FlowRow): LinkedStep[] {
    const linkNumbers = new Map<string, number>(); // 한 체인의 모든 스텝이 함께 씀 (같은 파일은 어디서나 같은 색)
    const steps = row.steps.map((step) => ({ ...step, handoff: [] as string[], linkedIn: new Set<string>(), linkedOut: new Set<string>(), linkNumbers }));
    for (let index = 1; index < steps.length; index++) {
      const prev = steps[index - 1];
      const step = steps[index];
      const prevOut = new Set(prev.outFiles.map(fileKey));
      for (const file of step.inFiles) {
        const key = fileKey(file);
        if (!prevOut.has(key)) continue;
        step.handoff.push(file);
        step.linkedIn.add(key);
        prev.linkedOut.add(key);
        // 새로 나온 연결이면 다음 번호를 줌. 번호마다 색이 다름
        if (!linkNumbers.has(key)) linkNumbers.set(key, linkNumbers.size + 1);
      }
    }
    return steps;
  }

  // 이어진 파일의 색 (이어지지 않은 파일은 색 없음)
  function linkStyle(step: LinkedStep, file: string): string | undefined {
    const linkNumber = step.linkNumbers.get(fileKey(file));
    return linkNumber ? linkColorStyle(linkNumber) : undefined;
  }

  // 검색어로 찾을 이름: 스크립트명과 입력·출력 파일명. 서버의 searchFiles 는 TS·C 소스 안의 파일명으로는 체인을 찾지 않음
  const searchNames = (step: FlowStep) => [step.jobId, ...[...step.inFiles, ...step.outFiles].map(baseName)];

  // 화면의 스크립트·파일을 그대로 담은 텍스트 (엑셀·메모장에 붙여 넣기용)
  const toCopyText = (row: FlowRow) => `${row.chainId}\t${row.stepCnt}\t"${row.flowText.replace(/"/g, '""')}"`;

  // 예: $$[DR_UN_SYB]/MAN/a.dat → /fsshare21/batch/unload/MAN/a.dat
  function fileWithPath(step: FlowStep, file: string): string {
    const path = step.filePaths?.[file];
    return path ? `${file} → ${path}` : file;
  }

  // 스텝에 마우스를 올리면 보이는 설명 (파일은 환경변수 경로 → 절대경로)
  function stepTitle(step: FlowStep, index: number): string {
    const biz = step.bizCd ? ` · ${step.bizCd}` : "";
    const unused = step.useYn === "N" ? " · 미사용" : "";
    return [
      `${index + 1}. ${step.jobId} (seq ${step.stepSeq}${biz}${unused})`,
      ...(step.collected ? [] : ["수집된 소스 없음"]),
      ...step.inFiles.map((file) => `입력 ${fileWithPath(step, file)}`),
      ...step.outFiles.map((file) => `출력 ${fileWithPath(step, file)}`),
    ].join("\n");
  }
</script>

<BatchChainLayout
  title="배치체인 In/Out 파일흐름"
  guide="같은 색 선은 서로 이어지는 파일(앞 스텝 출력 → 다음 스텝 입력), 회색은 소스 미수집"
  endpoint="/batchchain/flow"
  failMessage="배치 체인 파일흐름 조회에 실패했습니다."
  sortOptions={SORT_OPTIONS}
  defaultSort="chain:asc"
  searchLabel="체인ID, 스크립트명, 파일명 검색"
  {searchNames}
  {toSteps}
  {toCopyText}
>
  {#snippet meta(row: FlowRow, steps: LinkedStep[])}
    {@const linkCount = steps.filter((step) => step.handoff.length).length}
    {row.stepCnt}스텝{#if linkCount}{" · "}<em>파일 연결 {linkCount}</em>{/if}
  {/snippet}

  {#snippet stepItem(step: LinkedStep, index: number, matched: boolean)}
    <div
      class="bc-step"
      class:has-source={step.collected}
      class:is-unused={step.useYn === "N"}
      class:is-match={matched}
      title={stepTitle(step, index)}
    >
      {step.jobId}
      {#each step.inFiles as file}<small class:is-linked={step.linkedIn.has(fileKey(file))} style={linkStyle(step, file)} data-link-in={step.linkedIn.has(fileKey(file)) ? step.linkNumbers.get(fileKey(file)) : undefined}><span>입력</span>{baseName(file)}</small>{/each}
      {#each step.outFiles as file}<small class:is-linked={step.linkedOut.has(fileKey(file))} style={linkStyle(step, file)} data-link-out={step.linkedOut.has(fileKey(file)) ? step.linkNumbers.get(fileKey(file)) : undefined}><span>출력</span>{baseName(file)}</small>{/each}
    </div>
  {/snippet}

  {#snippet flowLines()}<BatchChainLines />{/snippet}
</BatchChainLayout>
