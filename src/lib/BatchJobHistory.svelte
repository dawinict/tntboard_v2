<script lang="ts">
  import { createEventDispatcher, onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import { CommonCodeCascade, DateTimeRange } from "./components/common";

  export let initialJobId = "";

  type HistoryRow = {
    jobId: string;
    jobName: string;
    deptSeCd: string;
    deptSeNm: string | null;
    bizSeCd: string;
    bizSeNm: string | null;
    seq: number;
    inDataFile: string | null;
    outDataFile: string | null;
    batchStart: string;
    batchEnd: string;
    verificationResult: string | null;
    createdAt: string;
  };

  const dispatch = createEventDispatcher<{
    back: void;
    sourceAnalysis: { deptSeCd: string; bizSeCd: string; jobId: string };
  }>();
  const inputClassName = "min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm text-gray-100 focus:border-sky-400 focus:outline-none";
  const buttonClassName = "rounded-md border border-gray-500 px-3 py-2 text-sm text-gray-100 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50";
  let deptSeCd = "";
  let bizSeCd = "";
  let searchJobId = initialJobId;
  let fromDateTime = "";
  let toDateTime = "";
  let rows: HistoryRow[] = [];
  let loading = false;
  let saving = false;
  let importing = false;
  let errorMessage = "";
  let notice = "";
  let showForm = false;
  let editingRow: HistoryRow | null = null;
  let formJobId = "";
  let inDataFile = "";
  let outDataFile = "";
  let batchStart = "";
  let batchEnd = "";
  let verificationResult = "";
  let importFile: File | null = null;
  let importJobId = initialJobId;

  onMount(() => {
    if (initialJobId) search();
  });

  async function responseJson(response: Response) {
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || response.statusText);
    return body;
  }

  async function search() {
    errorMessage = "";
    notice = "";
    if (!searchJobId.trim() && (!deptSeCd || !bizSeCd)) {
      errorMessage = "작업ID를 입력하거나 부서와 업무코드를 선택해 주세요.";
      return;
    }
    if (fromDateTime && toDateTime && toDateTime < fromDateTime) {
      errorMessage = "조회 종료 일시는 시작 일시보다 빠를 수 없습니다.";
      return;
    }
    loading = true;
    try {
      const params = new URLSearchParams();
      if (searchJobId.trim()) params.set("jobId", searchJobId.trim());
      else {
        params.set("deptSeCd", deptSeCd);
        params.set("bizSeCd", bizSeCd);
      }
      if (fromDateTime) params.set("fromDateTime", fromDateTime);
      if (toDateTime) params.set("toDateTime", toDateTime);
      rows = await responseJson(await fetch(`${$rooturl}/batchjobs/history?${params}`));
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "배치 작업 이력 조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  function toInputDateTime(value: string) {
    return value ? value.replace(" ", "T").slice(0, 16) : "";
  }

  function openForm(row?: HistoryRow) {
    editingRow = row ?? null;
    formJobId = row?.jobId ?? searchJobId.trim();
    inDataFile = row?.inDataFile ?? "";
    outDataFile = row?.outDataFile ?? "";
    batchStart = toInputDateTime(row?.batchStart ?? "");
    batchEnd = toInputDateTime(row?.batchEnd ?? "");
    verificationResult = row?.verificationResult ?? "";
    showForm = true;
    errorMessage = "";
  }

  async function saveDetail(event: SubmitEvent) {
    event.preventDefault();
    if (!formJobId.trim()) {
      errorMessage = "회차를 등록할 작업ID를 정확히 입력해 주세요.";
      return;
    }
    if (!batchStart || !batchEnd) {
      errorMessage = "배치 시작과 종료 일시를 모두 입력해 주세요.";
      return;
    }
    if (batchEnd < batchStart) {
      errorMessage = "배치 종료 시각은 시작 시각보다 빠를 수 없습니다.";
      return;
    }
    saving = true;
    errorMessage = "";
    try {
      const editing = editingRow !== null;
      const url = editing
        ? `${$rooturl}/batchjobs/history/${encodeURIComponent(formJobId)}/${editingRow?.seq}`
        : `${$rooturl}/batchjobs/history/${encodeURIComponent(formJobId)}`;
      const response = await fetch(url, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inDataFile, outDataFile, batchStart, batchEnd, verificationResult }),
      });
      await responseJson(response);
      showForm = false;
      notice = editing ? "회차 이력을 수정했습니다." : "회차 이력을 등록했습니다.";
      searchJobId = formJobId;
      await search();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "회차 이력 저장에 실패했습니다.";
    } finally {
      saving = false;
    }
  }

  function downloadTemplate() {
    const contents = [
      "IN_DATA_FILE,OUT_DATA_FILE,BATCH_START,BATCH_END,VERIFI_RSLT",
      '"/data/input.dat","/data/output.dat","2026-10-28 09:00:00","2026-10-28 09:30:00","검증 완료"',
      "",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", contents], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "batch_job_history_template.dat";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function importCsv() {
    if (!importJobId.trim()) {
      errorMessage = "파일 등록은 작업ID를 정확히 입력해야 합니다.";
      return;
    }
    if (!importFile) {
      errorMessage = ".dat 또는 CSV 파일을 선택해 주세요.";
      return;
    }
    importing = true;
    errorMessage = "";
    notice = "";
    try {
      const params = new URLSearchParams({ jobId: importJobId.trim() });
      const response = await fetch(`${$rooturl}/batchjobs/history/import?${params}`, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: await importFile.text(),
      });
      const body = await responseJson(response);
      notice = `${body.importedCount}건의 회차 이력을 등록했습니다.`;
      importFile = null;
      const fileInput = document.getElementById("batch-history-file");
      if (fileInput instanceof HTMLInputElement) fileInput.value = "";
      searchJobId = importJobId.trim();
      await search();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "파일 등록에 실패했습니다.";
    } finally {
      importing = false;
    }
  }
</script>

<section class="mx-auto w-10/12 space-y-4 py-6 text-gray-100">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="text-2xl font-semibold">배치작업이력</h1>
      <p class="mt-1 text-sm text-gray-300">수행한 배치 작업의 회차와 사후 검증 결과를 관리합니다.</p>
    </div>
    <button class={buttonClassName} on:click={() => dispatch("back")}>작업 목록</button>
  </header>

  <div class="space-y-3 rounded-lg border border-gray-600 bg-gray-800 p-4">
    <div class="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto]">
      <label class="block text-sm">작업ID
        <input class={inputClassName + " mt-1.5"} bind:value={searchJobId} on:keydown={(event) => event.key === "Enter" && search()} />
      </label>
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
      <button class={buttonClassName + " self-end"} on:click={search} disabled={loading}>
        {loading ? "조회 중..." : "검색"}
      </button>
    </div>
    <DateTimeRange
      bind:startValue={fromDateTime}
      bind:endValue={toDateTime}
      startLabel="배치 시작 일시 (부터)"
      endLabel="배치 종료 일시 (까지)"
    />
  </div>

  <div class="grid gap-4 rounded-lg border border-gray-600 bg-gray-800 p-4 md:grid-cols-[1fr_1fr_auto_auto] md:items-end">
    <label class="block text-sm">파일 등록 대상 작업ID
      <input class={inputClassName + " mt-1.5"} bind:value={importJobId} placeholder="예: B-TAA-001" />
    </label>
    <label class="block text-sm">CSV 형식 .dat 파일
      <input
        id="batch-history-file"
        class="mt-1.5 block min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm"
        type="file"
        accept=".dat,.csv,text/csv"
        on:change={(event) => (importFile = event.currentTarget.files?.[0] ?? null)}
      />
    </label>
    <button class={buttonClassName} on:click={downloadTemplate}>양식 다운로드</button>
    <button class={buttonClassName} on:click={importCsv} disabled={importing}>{importing ? "등록 중..." : ".dat 등록"}</button>
  </div>

  <div class="flex justify-end">
    <button class={buttonClassName} on:click={() => openForm()}>회차 등록</button>
  </div>

  {#if errorMessage}<p class="rounded border border-red-500 bg-red-950/40 p-3 text-red-200" role="alert">{errorMessage}</p>{/if}
  {#if notice}<p class="rounded border border-emerald-600 bg-emerald-950/30 p-3 text-emerald-200" role="status">{notice}</p>{/if}

  <div class="overflow-x-auto rounded-lg border border-gray-600">
    <table class="w-full border-collapse text-left text-sm">
      <thead class="bg-gray-700">
        <tr>
          <th class="p-3">작업ID</th><th class="p-3">작업명</th><th class="p-3">회차</th>
          <th class="p-3">배치 시작</th><th class="p-3">배치 종료</th>
          <th class="p-3">IN 파일</th><th class="p-3">OUT 파일</th>
          <th class="p-3">검증결과</th><th class="p-3">관리</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row (`${row.jobId}:${row.seq}`)}
          <tr class="border-t border-gray-700 align-top hover:bg-gray-700/60">
            <td class="whitespace-nowrap p-3">
              <button
                type="button"
                class="underline underline-offset-2"
                title="작업 구조 소스 분석"
                on:click={() => dispatch("sourceAnalysis", {
                  deptSeCd: row.deptSeCd,
                  bizSeCd: row.bizSeCd,
                  jobId: row.jobId
                })}
              >{row.jobId}</button>
            </td>
            <td class="p-3">{row.jobName}</td>
            <td class="p-3">{row.seq}</td>
            <td class="whitespace-nowrap p-3">{row.batchStart}</td>
            <td class="whitespace-nowrap p-3">{row.batchEnd}</td>
            <td class="max-w-48 break-all p-3">{row.inDataFile || "-"}</td>
            <td class="max-w-48 break-all p-3">{row.outDataFile || "-"}</td>
            <td class="max-w-64 whitespace-pre-wrap p-3">{row.verificationResult ? "Y" : "N"}</td>
            <td class="p-3"><button class="underline" on:click={() => openForm(row)}>수정</button></td>
          </tr>
        {:else}
          <tr><td class="p-8 text-center text-gray-300" colspan="9">{loading ? "조회 중입니다." : "조회된 이력이 없습니다."}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

{#if showForm}
  <div class="fixed inset-0 z-40 flex items-center justify-center bg-gray-950/70 p-4" role="presentation" on:click={(event) => event.target === event.currentTarget && (showForm = false)}>
    <section class="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-gray-500 bg-gray-800 p-5 text-gray-100 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="batch-history-form-title">
      <h2 id="batch-history-form-title" class="mb-4 text-xl font-semibold">{editingRow ? "회차 이력 수정" : "회차 이력 등록"}</h2>
      <form class="space-y-4" on:submit={saveDetail}>
        <label class="block text-sm">작업ID
          <input disabled class={inputClassName + " mt-1.5"} bind:value={formJobId} required readonly={Boolean(editingRow)} />
        </label>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-sm">IN 파일 경로
            <input class={inputClassName + " mt-1.5"} bind:value={inDataFile} maxlength="255" />
          </label>
          <label class="block text-sm">OUT 파일 경로
            <input class={inputClassName + " mt-1.5"} bind:value={outDataFile} maxlength="255" />
          </label>
        </div>
        <DateTimeRange
          bind:startValue={batchStart}
          bind:endValue={batchEnd}
          startLabel="배치 시작 일시"
          endLabel="배치 종료 일시"
          required={true}
        />
        <label class="block text-sm">검증 결과
          <textarea class={inputClassName + " mt-1.5 min-h-32"} bind:value={verificationResult} maxlength="1000000"></textarea>
        </label>
        {#if errorMessage}<p class="text-sm text-red-300" role="alert">{errorMessage}</p>{/if}
        <div class="flex justify-end gap-2 border-t border-gray-600 pt-4">
          <button type="button" class={buttonClassName} on:click={() => (showForm = false)}>취소</button>
          <button type="submit" class={buttonClassName} disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
        </div>
      </form>
    </section>
  </div>
{/if}
