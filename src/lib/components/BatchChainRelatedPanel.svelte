<script lang="ts">
  // =============================================================
  // BatchChainRelatedPanel.svelte — 체인 1개의 스크립트별 연관 정보 패널
  //   스크립트를 누르면 바로 아래에 연관 정보가 펼쳐짐
  //   디자인: batchChain.css 의 bc-rel- 부분 (.bc-page 안에서만 사용)
  //   서버: GET /batchchain/related?chainId=&jobId= (servers/model/tbatchChainRelated.js)
  //   사용처: BatchChainLayout.svelte 의 '자세히' 버튼 (배치체인, 배치체인 파일흐름)
  // =============================================================
  import { rooturl } from "../../aqtstore";
  import SourceFileContentModal from "./SourceFileContentModal.svelte";

  type PanelStep = { stepSeq: number; jobId: string; useYn: string };
  type RelatedFile = { type: string; name: string; via?: string; resolved?: boolean; logId?: string; path?: string };
  type RelatedTable = { name: string; access: string; via?: string };
  type ScriptSource = { logId: string; name: string; bizSeCd: string; servers: string };
  type RelatedInfo = { jobId: string; scripts?: ScriptSource[]; files: RelatedFile[]; tables: RelatedTable[]; source: string; collected?: number };
  type RelatedState = { status: "loading" | "ok" | "error"; data?: RelatedInfo; message?: string };

  export let chainId: string;
  export let steps: PanelStep[] = [];
  /** 처음 열 때 모든 스크립트의 연관 정보를 펼칠지 */
  export let openAll = true;

  const FILE_TYPE_LABEL: Record<string, string> = { SQL_TEXT: "SQL문", IN: "입력", OUT: "출력" };

  let picked = new Set<string>(); // 연관 정보를 펼친 스크립트
  let related: Record<string, RelatedState> = {}; // 스크립트별 연관 정보 캐시
  let closedSections = new Set<string>(); // 접어 둔 '연관 파일' 섹션

  // 소스 보기 팝업
  let showFileContent = false;
  let contentLogId: string | null = null;
  let contentFileName = "";
  let contentFileExt = "";

  function openFileContent(file: RelatedFile) {
    if (!file.logId) return;
    contentLogId = file.logId;
    contentFileName = file.name;
    contentFileExt = file.name.includes(".") ? file.name.split(".").pop() ?? "" : "";
    showFileContent = true;
  }

  async function loadRelated(job: string) {
    if (related[job]?.status === "ok" || related[job]?.status === "loading") return;
    related = { ...related, [job]: { status: "loading" } };
    try {
      const params = new URLSearchParams({ chainId, jobId: job });
      const response = await fetch(`${$rooturl}/batchchain/related?${params}`);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message ?? "요청에 실패했습니다.");
      related = { ...related, [job]: { status: "ok", data: body as RelatedInfo } };
    } catch (error) {
      const message = error instanceof Error ? error.message : "연관정보 조회에 실패했습니다.";
      related = { ...related, [job]: { status: "error", message } };
    }
  }

  function toggleStep(job: string) {
    const next = new Set(picked);
    if (next.has(job)) next.delete(job);
    else {
      next.add(job);
      loadRelated(job);
    }
    picked = next;
  }

  function showAll() {
    picked = new Set(steps.map((step) => step.jobId));
    steps.forEach((step) => loadRelated(step.jobId));
  }

  function hideAll() {
    picked = new Set();
  }

  function toggleSection(key: string) {
    const next = new Set(closedSections);
    next.has(key) ? next.delete(key) : next.add(key);
    closedSections = next;
  }

  if (openAll) showAll();
</script>

<div class="bc-rel">
  <div class="bc-rel-head">
    <div>
      <strong>스크립트 {steps.length}개</strong>
      <span>누르면 바로 아래에 연관 정보가 펼쳐집니다</span>
    </div>
    <div class="bc-rel-tools">
      <button type="button" on:click={showAll}>전체 보기</button>
      <button type="button" on:click={hideAll}>전체 닫기</button>
    </div>
  </div>

  <ol class="bc-rel-steps">
    {#each steps as step, index (step.stepSeq)}
      {@const on = picked.has(step.jobId)}
      {@const info = related[step.jobId]}
      <li class:is-open={on} class:is-unused={step.useYn === "N"}>
        <button type="button" class="bc-rel-step" aria-expanded={on} on:click={() => toggleStep(step.jobId)}>
          <span class="bc-rel-no">{index + 1}</span>
          <span class="bc-rel-name">{step.jobId}</span>
          <span class="bc-rel-seq">seq {step.stepSeq}{step.useYn === "N" ? " · 미사용" : ""}</span>
          <span class="bc-rel-chevron" aria-hidden="true"></span>
        </button>

        {#if on}
          <div class="bc-rel-body">
            {#if !info || info.status === "loading"}
              <p class="bc-rel-note">연관정보를 불러오는 중입니다...</p>
            {:else if info.status === "error"}
              <p class="bc-rel-note is-error" role="alert">{info.message}</p>
            {:else if info.data && info.data.source === "db" && !info.data.collected}
              <p class="bc-rel-note">수집된 소스가 없습니다. (rsync_terastream_logs 에 {step.jobId} 가 없음)</p>
            {:else if info.data}
              {@const files = info.data.files}
              {@const scripts = info.data.scripts ?? []}
              {@const fileKey = `${step.jobId}|files`}
              {@const closed = closedSections.has(fileKey)}
              <div class="bc-rel-bar">
                <button type="button" class="bc-rel-section" aria-expanded={!closed} on:click={() => toggleSection(fileKey)}>
                  연관 파일 <b>{files.length}</b><span class="bc-rel-chevron" aria-hidden="true"></span>
                </button>
                {#if info.data.source === "hardcoded"}
                  <span class="bc-rel-temp" title="DB 조회가 아니라 서버에 하드코딩된 임시 값입니다.">임시 값</span>
                {/if}
                {#each scripts as script (script.logId)}
                  {@const suffix = scripts.length > 1 ? ` (${script.bizSeCd} / ${script.servers})` : ""}
                  <button
                    type="button"
                    class="bc-rel-source"
                    title="{script.name} 소스 보기{suffix}"
                    on:click={() => openFileContent({ type: "SH", name: script.name, logId: script.logId })}
                  >소스 보기{suffix}</button>
                {/each}
              </div>
              {#if !closed}
                <ul class="bc-rel-files">
                  {#each files as file}
                    <li>
                      <span class="bc-rel-tag" class:is-in={file.type === "IN"} class:is-out={file.type === "OUT"}>{FILE_TYPE_LABEL[file.type] ?? file.type}</span>
                      <div>
                        {#if file.logId}
                          <button type="button" class="bc-rel-link" title="눌러서 소스 내용 보기" on:click={() => openFileContent(file)}>{file.name}</button>
                        {:else}
                          <span>{file.name}</span>
                        {/if}
                        {#if file.resolved === false}<em title="호출 대상 파일이 rsync_terastream_logs 에 수집되어 있지 않습니다.">파일 미수집</em>{/if}
                        {#if file.path}<small class="bc-rel-path" title="env_code 로 바꾼 실제 경로">→ {file.path}</small>{/if}
                        {#if file.via}<small>← {file.via}</small>{/if}
                      </div>
                    </li>
                  {:else}
                    <li class="bc-rel-note">연관 파일이 없습니다.</li>
                  {/each}
                </ul>
              {/if}
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ol>
</div>

<SourceFileContentModal bind:open={showFileContent} logId={contentLogId} fileName={contentFileName} fileExt={contentFileExt} />
