<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { rooturl } from "../aqtstore";
  import { CommonCodeCascade, DateTimeInput } from "./components/common";
  import SourceTransferStatusModal from "./components/SourceTransferStatusModal.svelte";

  type Master = {
    jobId: string;
    jobName: string;
    deptSeCd: string;
    deptSeNm: string | null;
    bizSeCd: string;
    bizSeNm: string | null;
    inDataFileInfo: string | null;
    outDataFileInfo: string | null;
    batchExecFile: string | null;
    sourceName: string | null;
    importantYn: "Y" | "N";
    createdAt: string;
    historyCount: number;
  };
  type Shell = {
    logId: number;
    fileName: string;
    filePath: string;
    srcServer: string;
    tgtServer: string;
  };

  const dispatch = createEventDispatcher<{ openHistory: string }>();
  const selectClassName = "min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm text-gray-100 focus:border-sky-400 focus:outline-none";
  const buttonClassName = "rounded-md border border-gray-500 px-3 py-2 text-sm text-gray-100 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50";
  let deptSeCd = "";
  let bizSeCd = "";
  let formDeptSeCd = "";
  let formBizSeCd = "";
  let searchJobId = "";
  let regDateTime = "";
  let rows: Master[] = [];
  let loading = false;
  let saving = false;
  let errorMessage = "";
  let notice = "";
  let showForm = false;
  let editingJobId = "";
  let formJobId = "";
  let importFile: File | null = null;
  let importing = false;
  let jobName = "";
  let inDataFileInfo = "";
  let outDataFileInfo = "";
  let batchExecFile = "";
  let sourceName = "";
  let importantYn: "Y" | "N" = "N";
  let shells: Shell[] = [];
  let selectedShellId = "";
  let lastShellBiz = "";
  let showTransferStatus = false;

  $: selectedShell = shells.find((shell) => String(shell.logId) === selectedShellId);
  $: if (showForm && formBizSeCd && formBizSeCd !== lastShellBiz) loadShells(formBizSeCd);

  async function responseJson(response: Response) {
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || response.statusText);
    return body;
  }

  async function search() {
    errorMessage = "";
    if (!deptSeCd || !bizSeCd) {
      errorMessage = "목록 조회를 위해 부서와 업무코드를 선택해 주세요.";
      return;
    }
    loading = true;
    notice = "";
    try {
      const params = new URLSearchParams({ deptSeCd, bizSeCd });
      if (searchJobId.trim()) params.set("jobId", searchJobId.trim());
      if (regDateTime) params.set("regDateTime", regDateTime);
      rows = await responseJson(await fetch(`${$rooturl}/batchjobs?${params}`));
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "배치 작업 목록 조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  async function loadShells(code: string) {
    lastShellBiz = code;
    try {
      const params = new URLSearchParams({ bizSeCd: code });
      const loaded = await responseJson(await fetch(`${$rooturl}/batchjobs/shells?${params}`));
      if (bizSeCd === code) shells = loaded;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "쉘 파일 목록 조회에 실패했습니다.";
    }
  }

  function resetForm(row?: Master) {
    editingJobId = row?.jobId ?? "";
    formJobId = row?.jobId ?? "";
    jobName = row?.jobName ?? "";
    inDataFileInfo = row?.inDataFileInfo ?? "";
    outDataFileInfo = row?.outDataFileInfo ?? "";
    batchExecFile = row?.batchExecFile ?? "";
    sourceName = row?.sourceName ?? "";
    importantYn = row?.importantYn ?? "N";
    selectedShellId = "";
    formDeptSeCd = row?.deptSeCd ?? deptSeCd;
    formBizSeCd = row?.bizSeCd ?? bizSeCd;
    showForm = true;
    errorMessage = "";
    if (formBizSeCd !== lastShellBiz) loadShells(formBizSeCd);
  }

  async function saveMaster(event: SubmitEvent) {
    event.preventDefault();
    if (!formDeptSeCd || !formBizSeCd) {
      errorMessage = "부서와 업무코드를 선택해 주세요.";
      return;
    }
    if (!formJobId.trim()) {
      errorMessage = "작업ID를 입력해 주세요.";
      return;
    }
    saving = true;
    errorMessage = "";
    try {
      const payload = {
        jobId: formJobId.trim(),
        jobName,
        deptSeCd: formDeptSeCd,
        bizSeCd: formBizSeCd,
        inDataFileInfo,
        outDataFileInfo,
        batchExecFile,
        sourceName,
        importantYn,
      };
      const url = editingJobId
        ? `${$rooturl}/batchjobs/${encodeURIComponent(editingJobId)}`
        : `${$rooturl}/batchjobs`;
      const response = await fetch(url, {
        method: editingJobId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await responseJson(response);
      showForm = false;
      notice = editingJobId ? "작업을 수정했습니다." : `작업을 등록했습니다. 작업ID: ${body.jobId}`;
      await search();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "배치 작업 저장에 실패했습니다.";
    } finally {
      saving = false;
    }
  }

  function downloadImportTemplate() {
    const contents = [
      "JOB_ID,JOB_NAME,DIV_CD,BIZ_SE_CD,IN_DATA_FILE_INFO,OUT_DATA_FILE_INFO,BATCH_EXEC_FILE,SOURCE_NAME,IMPORTANT_YN",
      '"batch_main.sh","배치 작업명","부서코드","업무코드","IN 파일 정보","OUT 파일 정보","/batch/batch_main.sh","소스명","N"',
      ""
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", contents], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "batch_job_template.dat";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function importMasters() {
    if (!importFile) {
      errorMessage = ".dat 또는 CSV 파일을 선택해 주세요.";
      return;
    }
    importing = true;
    errorMessage = "";
    notice = "";
    try {
      const response = await fetch(`${$rooturl}/batchjobs/import`, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: await importFile.text()
      });
      const body = await responseJson(response);
      notice = `${body.importedCount}건의 배치 작업을 등록했습니다.`;
      importFile = null;
      const fileInput = document.getElementById("batch-job-import-file");
      if (fileInput instanceof HTMLInputElement) fileInput.value = "";
      if (deptSeCd && bizSeCd) await search();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "배치 작업 파일 등록에 실패했습니다.";
    } finally {
      importing = false;
    }
  }

  async function deleteMaster(row: Master) {
    if (!confirm(`${row.jobId} 작업을 삭제하시겠습니까?`)) return;
    errorMessage = "";
    notice = "";
    try {
      const response = await fetch(`${$rooturl}/batchjobs/${encodeURIComponent(row.jobId)}`, {
        method: "DELETE",
      });
      await responseJson(response);
      notice = "작업을 삭제했습니다.";
      await search();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "배치 작업 삭제에 실패했습니다.";
    }
  }
</script>

<section class="mx-auto w-10/12 space-y-4 py-6 text-gray-100">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="text-2xl font-semibold">배치작업목록</h1>
      <p class="mt-1 text-sm text-gray-300">수행 대상 배치 작업의 기본 정보를 관리합니다.</p>
    </div>
    <button class={buttonClassName} on:click={() => resetForm()}>작업 등록</button>
  </header>

  <div class="grid gap-3 rounded-lg border border-gray-600 bg-gray-800 p-4 md:grid-cols-[1fr_auto_auto] md:items-end">
    <label class="block text-sm">CSV 형식 .dat 파일 (작업 등록 항목)
      <input
        id="batch-job-import-file"
        class="mt-1.5 block min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm"
        type="file"
        accept=".dat,.csv,text/csv"
        on:change={(event) => (importFile = event.currentTarget.files?.[0] ?? null)}
      />
    </label>
    <button class={buttonClassName} on:click={downloadImportTemplate}>양식 다운로드</button>
    <button class={buttonClassName} on:click={importMasters} disabled={importing}>
      {importing ? "등록 중..." : ".dat 등록"}
    </button>
    <p class="text-xs text-gray-300 md:col-span-3">필수 컬럼: JOB_ID, JOB_NAME, DIV_CD, BIZ_SE_CD. 파일 내 모든 행이 정상일 때 함께 등록됩니다.</p>
  </div>

  <div class="grid gap-3 rounded-lg border border-gray-600 bg-gray-800 p-4 md:grid-cols-[1fr_1fr_1fr_1fr_auto]">
    <div class="md:col-span-2">
      <CommonCodeCascade
        parentCategory="divCd"
        childCategory="bizDiv"
        bind:parentValue={deptSeCd}
        bind:childValue={bizSeCd}
        parentLabel="부서"
        childLabel="업무코드"
      />
    </div>
    <DateTimeInput
      bind:value={regDateTime}
      label="등록일시"
      className={selectClassName}
    />
    <label class="block text-sm">
      <span class="mb-1.5 block">작업ID</span>
      <input class={selectClassName} bind:value={searchJobId} on:keydown={(event) => event.key === "Enter" && search()} />
    </label>
    <button class={buttonClassName + " self-end"} on:click={search} disabled={loading}>
      {loading ? "조회 중..." : "검색"}
    </button>
  </div>

  {#if errorMessage}<p class="rounded border border-red-500 bg-red-950/40 p-3 text-red-200" role="alert">{errorMessage}</p>{/if}
  {#if notice}<p class="rounded border border-emerald-600 bg-emerald-950/30 p-3 text-emerald-200" role="status">{notice}</p>{/if}

  <div class="overflow-x-auto rounded-lg border border-gray-600">
    <table class="w-full border-collapse text-left text-sm">
      <thead class="bg-gray-700">
        <tr>
          <th class="p-3">작업ID</th><th class="p-3">작업명</th><th class="p-3">부서 / 업무</th>
          <th class="p-3">IN 파일 정보</th><th class="p-3">OUT 파일 정보</th>
          <th class="p-3">중요검증</th><th class="p-3">관리</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.jobId)}
          <tr class="border-t border-gray-700 hover:bg-gray-700/60">
            <td class="whitespace-nowrap p-3">
              <button class="underline underline-offset-2" on:click={() => dispatch("openHistory", row.jobId)}>
                {row.jobId}
              </button>
            </td>
            <td class="p-3">{row.jobName}</td>
            <td class="p-3">{row.deptSeNm ?? row.deptSeCd} / {row.bizSeNm ?? row.bizSeCd}</td>
            <td class="max-w-56 break-all p-3">{row.inDataFileInfo || "-"}</td>
            <td class="max-w-56 break-all p-3">{row.outDataFileInfo || "-"}</td>
            <td class="p-3">{row.importantYn === "Y" ? "Y" : "N"}</td>
            <td class="whitespace-nowrap p-3">
              <button class="mr-2 underline" on:click={() => resetForm(row)}>수정</button>
              <button class="text-red-300 underline" on:click={() => deleteMaster(row)}>삭제</button>
            </td>
          </tr>
        {:else}
          <tr><td class="p-8 text-center text-gray-300" colspan="8">{loading ? "조회 중입니다." : "조회된 작업이 없습니다."}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

{#if showForm}
  <div class="fixed inset-0 z-40 flex items-center justify-center bg-gray-950/70 p-4" role="presentation" on:click={(event) => event.target === event.currentTarget && (showForm = false)}>
    <section class="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-gray-500 bg-gray-800 p-5 text-gray-100 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="batch-job-form-title">
      <h2 id="batch-job-form-title" class="mb-4 text-xl font-semibold">{editingJobId ? "배치 작업 수정" : "배치 작업 등록"}</h2>
      <form class="space-y-4" on:submit={saveMaster}>
        <label class="block text-sm">작업 ID (시작 쉘 파일명)
          <input
            class={selectClassName + " mt-1.5"}
            bind:value={formJobId}
            maxlength="50"
            required
            readonly={Boolean(editingJobId)}
            placeholder="예: batch_main.sh"
          />
        </label>
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="block text-sm">
            {#if editingJobId}
              <p class="mt-2 text-gray-300">{rows.find((row) => row.jobId === editingJobId)?.deptSeNm ?? formDeptSeCd} / {rows.find((row) => row.jobId === editingJobId)?.bizSeNm ?? formBizSeCd}</p>
            {:else}
              <CommonCodeCascade
                parentCategory="divCd"
                childCategory="bizDiv"
                bind:parentValue={formDeptSeCd}
                bind:childValue={formBizSeCd}
                parentLabel="부서"
                childLabel="업무코드"
              />
            {/if}
          </div>
          <label class="block text-sm">작업명
            <input class={selectClassName + " mt-1.5"} bind:value={jobName} maxlength="200" required />
          </label>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-sm">IN 파일 정보
            <input class={selectClassName + " mt-1.5"} bind:value={inDataFileInfo} maxlength="255" />
          </label>
          <label class="block text-sm">OUT 파일 정보
            <input class={selectClassName + " mt-1.5"} bind:value={outDataFileInfo} maxlength="255" />
          </label>
        </div>
<!--
        <label class="block text-sm">배치 실행 쉘
          <select
            class={selectClassName + " mt-1.5"}
            bind:value={selectedShellId}
            on:change={() => {
              if (!selectedShell) return;
              batchExecFile = `${selectedShell.filePath.replace(/[\\/]$/, "")}/${selectedShell.fileName}`;
            }}
          >
            <option value="">쉘 로그에서 선택 (선택사항)</option>
            {#each shells as shell (shell.logId)}
              <option value={String(shell.logId)}>{shell.filePath}/{shell.fileName}</option>
            {/each}
          </select>
        </label>
-->
        <label class="block text-sm">배치 실행 파일 경로
          <input class={selectClassName + " mt-1.5"} bind:value={batchExecFile} maxlength="255" />
        </label>
        {#if selectedShell}
          <button type="button" class={buttonClassName} on:click={() => (showTransferStatus = true)}>
            선택 쉘의 이관상태 조회
          </button>
        {/if}
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-sm">소스명
            <input class={selectClassName + " mt-1.5"} bind:value={sourceName} maxlength="255" />
          </label>
          <fieldset class="text-sm">
            <legend class="mb-2">중요검증 여부</legend>
            <label class="mr-4"><input type="radio" bind:group={importantYn} value="Y" /> Y</label>
            <label><input type="radio" bind:group={importantYn} value="N" /> N</label>
          </fieldset>
        </div>
        {#if errorMessage}<p class="text-sm text-red-300" role="alert">{errorMessage}</p>{/if}
        <div class="flex justify-end gap-2 border-t border-gray-600 pt-4">
          <button type="button" class={buttonClassName} on:click={() => (showForm = false)}>취소</button>
          <button type="submit" class={buttonClassName} disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
        </div>
      </form>
    </section>
  </div>
{/if}

{#if selectedShell}
  <SourceTransferStatusModal
    bind:open={showTransferStatus}
    rootIds={[selectedShell.logId]}
    srcServer={selectedShell.srcServer}
    tgtServer={selectedShell.tgtServer}
    title="배치 실행 쉘 이관 상태"
  />
{/if}
