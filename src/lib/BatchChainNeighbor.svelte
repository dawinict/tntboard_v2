<script lang="ts">
  // =============================================================
  // BatchChainNeighbor.svelte — 배치선후행 (배치작업 > 배치선후행)
  //   왼쪽: 조건에 맞는 작업 목록 (components/ScriptList.svelte)
  //   오른쪽 위: 고른 작업의 선행·후행 그림 (components/ScriptNeighborMap.svelte)
  //   오른쪽 아래: 고른 작업과 선행·후행 작업의 상세 (components/ScriptDetailTable.svelte)
  //   화면을 열거나 조회하면 목록의 첫 번째 작업을 바로 그립니다. 이름이 똑같은 작업이 있으면 그 작업을 그립니다.
  //   그림의 선행을 누르면 그 선행이, 후행을 누르면 그 후행이 더 펼쳐집니다. 다시 누르면 접힙니다.
  //   가운데 상자 밑의 "자세히"를 누르면 그림만 전체화면으로 보입니다 (components/ScriptMapPopup.svelte)
  //   상자 안의 돋보기를 누르면 그 작업의 수집된 소스(rsync_terastream_logs)를 팝업으로 보여줍니다 (components/SourceFileContentModal.svelte)
  //   "파일 업로드"로 CSV 형식의 .dat 파일을 테이블에 넣습니다 (components/BatchJobFlowUpload.svelte)
  //   테이블: batch_job_flow (배치분석 엑셀) / 서버: servers/model/tbatchChainNeighbor.js
  // =============================================================
  import { onMount } from "svelte";
  import { isLogged, rooturl } from "../aqtstore"; // $isLogged === 1: 관리자
  import { CommonCodeSelect } from "./components/common";
  import BatchJobFlowUpload from "./components/BatchJobFlowUpload.svelte";
  import ScriptDetailTable from "./components/ScriptDetailTable.svelte";
  import ScriptList from "./components/ScriptList.svelte";
  import ScriptMapPopup from "./components/ScriptMapPopup.svelte";
  import ScriptNeighborMap from "./components/ScriptNeighborMap.svelte";
  import SourceFileContentModal from "./components/SourceFileContentModal.svelte";
  import type { Columns, Neighbor, NeighborResult, Script, ScriptResult, Side } from "./components/scriptNeighbor";

  let deptCd = "";
  let conditions = { appCd: "", keyword: "", jobDesc: "" };
  let scriptResult: ScriptResult = { scripts: [], hasMore: false };
  let result: NeighborResult | null = null; // 고른 작업의 선행·후행
  let columns: Columns = { prev: [], next: [] }; // 그림의 선행 줄들과 후행 줄들
  let errorMessage = "";
  let notice = ""; // 업로드 결과
  let loading = false;
  let popupOpen = false; // 전체화면 팝업
  let sourceOpen = false; // 소스 보기 팝업
  let sourceLogId = "";
  let sourceTitle = "";

  $: clearAppCd(deptCd);
  $: hasList = scriptResult.scripts.length !== 1;

  // 부서를 바꾸면 전에 고른 업무코드가 그 부서 것이 아닐 수 있어 비움
  function clearAppCd(_deptCd: string) {
    conditions.appCd = "";
  }

  // ---------- 조회 ----------
  async function fetchJson(path: string, params: Record<string, string>) {
    const response = await fetch(`${$rooturl}/batchchain/${path}?${new URLSearchParams(params)}`);
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? "조회에 실패했습니다. 서버가 켜져 있는지 확인해 주세요.");
    return body;
  }

  const fetchNeighbors = (jobId: string): Promise<NeighborResult> => fetchJson("neighbors", { jobId });

  // 조회하는 동안 또 누르면 순서가 뒤바뀔 수 있어 무시하고, 오류가 나면 화면에 알려줌
  async function run(task: () => Promise<void>) {
    if (loading) return;
    loading = true;
    errorMessage = "";
    notice = "";
    try {
      await task();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  // 검색어와 이름이 똑같은 작업 (.sh 는 빼고 써도 됨). 없으면 첫 번째 작업
  function pickScript(scripts: Script[]): Script | undefined {
    const name = conditions.keyword.trim().toLowerCase();
    const sameScript = scripts.find((script) => [name, `${name}.sh`].includes(script.jobId.toLowerCase()));
    return sameScript ?? scripts[0];
  }

  async function search() {
    scriptResult = await fetchJson("scripts", { deptCd, ...conditions });
    const script = pickScript(scriptResult.scripts);
    if (script) await drawMap(script.jobId);
    else result = null;
  }

  // 파일을 넣은 뒤 목록과 그림을 새로 조회
  async function uploadAndSearch(upload: () => Promise<string>) {
    notice = await upload();
    await search();
  }

  // ---------- 그림 ----------
  const newColumn = (neighbors: Neighbor[]) => ({ neighbors, openedJobId: "" });

  async function drawMap(jobId: string) {
    const newResult = await fetchNeighbors(jobId);
    columns = { prev: [newColumn(newResult.prev)], next: [newColumn(newResult.next)] };
    result = newResult;
  }

  // 누른 작업의 바깥쪽 줄을 펼침. 이미 펼친 작업이면 접음. 그보다 바깥에 있던 줄은 누른 작업과 관계없어 지움
  async function toggleColumn(side: Side, columnIndex: number, jobId: string) {
    const innerColumns = columns[side].slice(0, columnIndex);
    const { neighbors, openedJobId } = columns[side][columnIndex];
    if (openedJobId === jobId) {
      columns = { ...columns, [side]: [...innerColumns, newColumn(neighbors)] };
      return;
    }
    const opened = await fetchNeighbors(jobId);
    columns = { ...columns, [side]: [...innerColumns, { neighbors, openedJobId: jobId }, newColumn(opened[side])] };
  }

  // 소스 보기 팝업이 위에 떠 있을 때 Esc 를 누르면 뒤의 전체화면 팝업이 닫히지 않게 함
  function closePopup() {
    if (!sourceOpen) popupOpen = false;
  }

  // ---------- 소스 보기 ----------
  async function openSource(jobId: string) {
    const { scripts } = await fetchJson("related", { jobId });
    if (!scripts.length) throw new Error(`${jobId} 의 소스가 아직 수집되지 않아 볼 수 없습니다. 소스를 수집한 뒤 다시 눌러 주세요.`);
    // 같은 이름이 여러 곳에서 수집됐으면 첫 번째를 보여주고, 어느 것인지 제목에 적음
    const [source] = scripts;
    sourceLogId = source.logId;
    sourceTitle = scripts.length > 1 ? `${source.name} · ${source.bizSeCd} ${source.servers}` : source.name;
    sourceOpen = true;
  }

  const onOpenSource = (jobId: string) => run(() => openSource(jobId));
  const onToggle = (side: Side, columnIndex: number, jobId: string) => run(() => toggleColumn(side, columnIndex, jobId));

  onMount(() => run(search));
</script>

<div class="fit-page mx-auto w-10/12 p-3">
  <section class="fit-card rounded-lg bg-gray-700">
    <header class="border-b-2 border-gray-500 p-3">
      <h1 class="text-2xl tracking-tight text-yellow-100">배치선후행</h1>
    </header>

    <form class="q-bar mx-3" on:submit|preventDefault={() => run(search)}>
      <CommonCodeSelect parentCd="divCd" bind:value={deptCd} placeholder="부서 전체" className="q-select" />
      <!-- 부서를 고르면 그 부서의 업무코드만 나옴 (공통코드 bizDiv 의 option_value1 = 부서코드) -->
      <CommonCodeSelect parentCd="bizDiv" filterField={deptCd ? "option_value1" : null} filterValue={deptCd} bind:value={conditions.appCd} placeholder="업무코드 전체" className="q-select" />
      <input class="q-search" type="search" placeholder="작업명 검색" aria-label="작업명 검색" maxlength="50" bind:value={conditions.keyword} />
      <input class="q-search" type="search" placeholder="작업내용 검색" aria-label="작업내용 검색" maxlength="50" bind:value={conditions.jobDesc} />
      <button type="submit" class="q-submit" disabled={loading}>{loading ? "조회 중..." : "조회"}</button>
      {#if $isLogged === 1}<div class="q-actions"><BatchJobFlowUpload disabled={loading} onUpload={(upload) => run(() => uploadAndSearch(upload))} /></div>{/if}
    </form>

    {#if errorMessage}
      <p class="mx-3 mb-3 rounded bg-red-100 p-3 text-red-800" role="alert">{errorMessage}</p>
    {/if}

    {#if notice}<p class="mx-3 mb-3 rounded bg-green-100 p-3 text-green-800" role="status">{notice}</p>{/if}

    <!-- 목록에 고를 것이 없으면(1개) 목록을 빼고 그림을 넓게 씀 -->
    <div class="work mx-3 mb-3" class:has-list={hasList}>
      {#if hasList}<ScriptList result={scriptResult} selectedJobId={result?.jobId ?? ""} onSelect={(jobId) => run(() => drawMap(jobId))} />{/if}

      {#if result}
        <div class="detail">
          <div class="panel map-area">
            <ScriptNeighborMap {result} {columns} {onToggle} onOpenDetail={() => (popupOpen = true)} {onOpenSource} />
          </div>
          <div class="panel detail-area"><ScriptDetailTable {result} /></div>
        </div>
      {:else}
        <p class="panel guide">{loading ? "조회 중입니다." : "조건에 맞는 작업이 없습니다. 조회조건을 바꿔 보세요."}</p>
      {/if}
    </div>
  </section>
</div>

{#if popupOpen && result}
  <ScriptMapPopup {result} {columns} {errorMessage} {onToggle} {onOpenSource} onClose={closePopup} />
{/if}
<SourceFileContentModal bind:open={sourceOpen} logId={sourceLogId} fileName={sourceTitle} fileExt="sh" />

<style>
  .work { display: grid; flex: 1; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 10px; min-height: 0; }
  .work.has-list { grid-template-columns: 300px minmax(0, 1fr); }
  .detail { display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; }
  .panel { border-radius: 12px; background: rgb(var(--c-inset)); }
  .guide { display: grid; place-items: center; color: rgb(var(--c-ink3)); }
  /* 그림과 상세 표가 남은 높이를 나눠 씀. 표가 짧으면 그만큼 그림이 커짐 */
  .map-area { position: relative; display: flex; flex: 1 1 300px; min-height: 0; overflow: auto; }
  .detail-area { flex: 0 1 auto; max-height: 42%; min-height: 90px; overflow: auto; }
  /* 폭이 좁으면 위아래로 쌓고 화면 전체가 스크롤 (theme.css 의 fit-page 와 같은 기준) */
  @media (max-width: 1000px) {
    .work { display: flex; flex-direction: column; }
    .work > :global(.list) { flex: none; max-height: 220px; }
    .map-area { flex: none; max-height: 480px; }
    .detail-area { max-height: none; }
  }
</style>
