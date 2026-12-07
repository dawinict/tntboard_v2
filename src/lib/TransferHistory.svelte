<script lang="ts">
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import * as XLSX from "xlsx-js-style";

  type TransferType = {
    code_id: string;
    code_nm: string;
  };

  type TransferMaster = {
    trns_dt: string;
    trns_se: string;
    trns_deg: number;
    biz_se_cd: string;
    code_reg_yn: string;
    reg_dt: string;
    file_count: number;
  };

  type TransferDetail = {
    seq: number;
    file_path: string;
    file_nm: string;
    file_ext: string;
    trns_cmpt_yn: string;
    reg_dt: string;
  };

  const today = new Date();
  let transferTypes: TransferType[] = [];
  let businessCodes: TransferType[] = [];
  let transferDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  let transferType = "";
  let businessCode = "";
  let histories: TransferMaster[] = [];
  let selectedHistoryKeys: string[] = [];
  let details: TransferDetail[] = [];
  let selectedHistory: TransferMaster | null = null;
  let loadingTypes = false;
  let loadingHistory = false;
  let loadingDetails = false;
  let errorMessage = "";

  $: allHistoriesSelected = histories.length > 0 &&
    histories.every((row) => selectedHistoryKeys.includes(historyKey(row)));
  $: someHistoriesSelected = histories.some((row) =>
    selectedHistoryKeys.includes(historyKey(row)),
  ) && !allHistoriesSelected;

  function apiBaseUrl() {
    if (typeof window === "undefined") return $rooturl;
    return `${window.location.protocol}//${window.location.hostname}:5880`;
  }

  async function fetchJson(url: string) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.message || `요청 실패 (${response.status})`);
      }
      return result;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error("서버 응답 시간이 초과되었습니다. 서버 연결을 확인해 주세요.");
      }
      throw error;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  function historyKey(row: TransferMaster) {
    return `${row.trns_dt}:${row.trns_se}:${row.trns_deg}`;
  }

  function toggleHistorySelection(row: TransferMaster, checked: boolean) {
    const key = historyKey(row);
    selectedHistoryKeys = checked
      ? [...new Set([...selectedHistoryKeys, key])]
      : selectedHistoryKeys.filter((selectedKey) => selectedKey !== key);
  }

  function toggleAllHistories(checked: boolean) {
    selectedHistoryKeys = checked ? histories.map(historyKey) : [];
  }

  function formatDate(value: string) {
    return value && /^\d{8}$/.test(value)
      ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
      : value || "-";
  }

  function codeName(codeId: string) {
    return transferTypes.find((item) => item.code_id === codeId)?.code_nm || codeId;
  }

  function businessCodeName(codeId: string) {
    return businessCodes.find((item) => item.code_id === codeId)?.code_nm || codeId;
  }

  async function loadTransferTypes() {
    loadingTypes = true;
    try {
      const result = await fetchJson(`${apiBaseUrl()}/comcode`);
      const activeCodes = result.filter(
        (code: TransferType & { parent_cd: string; use_yn: string }) =>
          code.use_yn === "Y",
      );
      transferTypes = activeCodes.filter(
        (code: TransferType & { parent_cd: string }) => code.parent_cd === "transSe",
      );
      businessCodes = activeCodes.filter(
        (code: TransferType & { parent_cd: string }) => code.parent_cd === "bizDiv",
      );
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "이관구분 조회 중 오류가 발생했습니다.";
    } finally {
      loadingTypes = false;
    }
  }

  async function searchHistory() {
    errorMessage = "";
    loadingHistory = true;
    selectedHistory = null;
    details = [];
    selectedHistoryKeys = [];
    try {
      const params = new URLSearchParams();
      if (transferDate) params.set("trns_dt", transferDate);
      if (transferType) params.set("trns_se", transferType);
      if (businessCode) params.set("biz_se_cd", businessCode);
      const result = await fetchJson(
        `${apiBaseUrl()}/trnshistory?${params.toString()}`,
      );
      histories = result;
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "이관 이력 조회 중 오류가 발생했습니다.";
      histories = [];
    } finally {
      loadingHistory = false;
    }
  }

  function downloadExcel() {
    const selectedKeys = new Set(selectedHistoryKeys);
    const selectedHistories = histories.filter((row) =>
      selectedKeys.has(historyKey(row)),
    );
    if (!selectedHistories.length) return;

    const data = [
      ["이관일", "이관구분", "회차", "업무코드", "코드 등록 여부", "총 파일 수", "등록일시"],
      ...selectedHistories.map((row) => [
        formatDate(row.trns_dt),
        codeName(row.trns_se),
        row.trns_deg,
        businessCodeName(row.biz_se_cd),
        row.code_reg_yn,
        row.file_count,
        row.reg_dt,
      ]),
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    worksheet["!cols"] = [
      { wch: 14 },
      { wch: 24 },
      { wch: 10 },
      { wch: 24 },
      { wch: 18 },
      { wch: 14 },
      { wch: 22 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "이관 이력");
    XLSX.writeFile(workbook, `이관_이력_${selectedHistories.length}건.xlsx`);
  }

  function downloadDetailsExcel() {
    if (!selectedHistory || !details.length) return;

    const data = [
      ["순번", "파일명", "확장자", "파일경로", "이관완료", "등록일시"],
      ...details.map((detail) => [
        detail.seq,
        detail.file_nm,
        detail.file_ext,
        detail.file_path,
        detail.trns_cmpt_yn,
        detail.reg_dt,
      ]),
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    worksheet["!cols"] = [
      { wch: 10 },
      { wch: 32 },
      { wch: 12 },
      { wch: 60 },
      { wch: 14 },
      { wch: 22 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "이관 파일 상세");
    XLSX.writeFile(
      workbook,
      `이관_파일상세_${selectedHistory.trns_dt}_${selectedHistory.trns_se}_${selectedHistory.trns_deg}회차.xlsx`,
    );
  }

  async function openDetails(row: TransferMaster) {
    selectedHistory = row;
    loadingDetails = true;
    errorMessage = "";
    try {
      const params = new URLSearchParams({
        trns_dt: row.trns_dt,
        trns_se: row.trns_se,
        trns_deg: String(row.trns_deg),
      });
      const result = await fetchJson(
        `${apiBaseUrl()}/trnshistory/details?${params}`,
      );
      details = result;
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "상세 이력 조회 중 오류가 발생했습니다.";
      details = [];
    } finally {
      loadingDetails = false;
    }
  }

  function closeDetails() {
    selectedHistory = null;
    details = [];
    errorMessage = "";
  }

  onMount(() => {
    loadTransferTypes();
  });
</script>

<div class="mx-auto w-10/12 p-3">
  <section class="rounded-lg bg-gray-700">
    <header class="border-b-2 border-gray-500 p-3">
      <h1 class="text-2xl tracking-tight text-yellow-100">이관 이력 조회</h1>
    </header>

    <div class="m-3 flex flex-wrap items-end gap-3 rounded-lg bg-gray-200 p-3">
      <label class="text-sm font-semibold text-gray-800">
        이관일
        <input class="history-input" type="date" bind:value={transferDate} />
      </label>
      <label class="text-sm font-semibold text-gray-800">
        이관구분
        <select class="history-input min-w-52" bind:value={transferType} disabled={loadingTypes}>
          <option value="">전체</option>
          {#each transferTypes as type (type.code_id)}
            <option value={type.code_id}>{type.code_nm} ({type.code_id})</option>
          {/each}
        </select>
      </label>
      <label class="text-sm font-semibold text-gray-800">
        업무코드
        <select class="history-input min-w-52" bind:value={businessCode} disabled={loadingTypes}>
          <option value="">전체</option>
          {#each businessCodes as code (code.code_id)}
            <option value={code.code_id}>{code.code_nm} ({code.code_id})</option>
          {/each}
        </select>
      </label>
      <button class="history-button" on:click={searchHistory} disabled={loadingHistory}>
        {loadingHistory ? "조회 중..." : "조회"}
      </button>
      <button class="history-button" on:click={downloadExcel} disabled={!selectedHistoryKeys.length || loadingHistory}>
        엑셀 다운로드{selectedHistoryKeys.length ? ` (${selectedHistoryKeys.length}건)` : ""}
      </button>
    </div>

    {#if errorMessage}
      <p class="mx-3 mb-3 rounded bg-red-100 p-3 text-red-800" role="alert">{errorMessage}</p>
    {/if}

    <div class="m-3 overflow-auto rounded-lg bg-gray-100">
      <table class="history-table w-full border-collapse text-left text-sm text-gray-800">
        <colgroup>
          <col style="width: 4%" />
          <col style="width: 12%" />
          <col style="width: 15%" />
          <col style="width: 8%" />
          <col style="width: 17%" />
          <col style="width: 16%" />
          <col style="width: 10%" />
          <col style="width: 18%" />
        </colgroup>
        <thead class="sticky top-0 bg-gray-300">
          <tr>
            <th class="history-cell text-center">
              <input
                type="checkbox"
                aria-label="이관 이력 전체 선택"
                checked={allHistoriesSelected}
                indeterminate={someHistoriesSelected}
                disabled={!histories.length || loadingHistory}
                on:change={(event) => toggleAllHistories(event.currentTarget.checked)}
              />
            </th>
            <th class="history-cell whitespace-nowrap">이관일</th>
            <th class="history-cell">이관구분</th>
            <th class="history-cell">회차</th>
            <th class="history-cell">업무코드</th>
            <th class="history-cell">코드 등록 여부</th>
            <th class="history-cell">총 파일 수</th>
            <th class="history-cell">등록일시</th>
          </tr>
        </thead>
        <tbody>
          {#if loadingHistory}
            <tr><td class="history-cell text-center" colspan="8">조회 중...</td></tr>
          {:else if histories.length === 0}
            <tr><td class="history-cell text-center" colspan="8">조회된 이관 이력이 없습니다.</td></tr>
          {:else}
            {#each histories as row (historyKey(row))}
              <tr class="hover:bg-blue-50">
                <td class="history-cell text-center">
                  <input
                    type="checkbox"
                    aria-label={`${formatDate(row.trns_dt)} ${codeName(row.trns_se)} ${row.trns_deg}회차 선택`}
                    checked={selectedHistoryKeys.includes(historyKey(row))}
                    on:change={(event) =>
                      toggleHistorySelection(row, event.currentTarget.checked)}
                  />
                </td>
                <td class="history-cell whitespace-nowrap">{formatDate(row.trns_dt)}</td>
                <td class="history-cell">{codeName(row.trns_se)}</td>
                <td class="history-cell">
                  <button
                    class="round-link"
                    aria-label={`회차 ${row.trns_deg} 상세 보기`}
                    on:click={() => openDetails(row)}
                  >
                    {row.trns_deg}
                  </button>
                </td>
                <td class="history-cell">{row.biz_se_cd}</td>
                <td class="history-cell">{row.code_reg_yn}</td>
                <td class="history-cell">{row.file_count}</td>
                <td class="history-cell whitespace-nowrap">{row.reg_dt}</td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </section>
</div>

{#if selectedHistory}
  <div
    class="modal-backdrop"
    role="presentation"
    on:click={(event) => {
      if (event.target === event.currentTarget) closeDetails();
    }}
  >
    <section
      class="modal-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
    >
      <header class="modal-header">
        <div>
          <h2 id="history-modal-title" class="text-xl font-semibold text-gray-900">이관 파일 상세</h2>
          <p class="mt-1 text-sm text-gray-600">
            {formatDate(selectedHistory.trns_dt)} · {codeName(selectedHistory.trns_se)}
            · {selectedHistory.trns_deg}회차 · 총 {selectedHistory.file_count}건
          </p>
        </div>
        <div class="flex gap-2">
          <button
            class="history-button"
            on:click={downloadDetailsExcel}
            disabled={loadingDetails || !details.length}
          >
            상세 엑셀 다운로드{details.length ? ` (${details.length}건)` : ""}
          </button>
          <button class="history-button" aria-label="상세 팝업 닫기" on:click={closeDetails}>닫기</button>
        </div>
      </header>
      <div class="max-h-[65vh] overflow-auto">
        {#if loadingDetails}
          <p class="p-6 text-center text-gray-600">파일 상세 조회 중...</p>
        {:else if details.length === 0}
          <p class="p-6 text-center text-gray-600">등록된 파일 상세 이력이 없습니다.</p>
        {:else}
          <table class="w-full border-collapse text-left text-sm text-gray-800">
            <thead class="sticky top-0 bg-gray-200">
              <tr>
                <th class="history-cell">순번</th>
                <th class="history-cell">파일명</th>
                <th class="history-cell">확장자</th>
                <th class="history-cell">파일경로</th>
                <th class="history-cell">이관완료</th>
                <th class="history-cell">등록일시</th>
              </tr>
            </thead>
            <tbody>
              {#each details as detail (detail.seq)}
                <tr>
                  <td class="history-cell">{detail.seq}</td>
                  <td class="history-cell">{detail.file_nm}</td>
                  <td class="history-cell">{detail.file_ext}</td>
                  <td class="history-cell break-all">{detail.file_path}</td>
                  <td class="history-cell">{detail.trns_cmpt_yn}</td>
                  <td class="history-cell">{detail.reg_dt}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </section>
  </div>
{/if}

<style>
  .history-input {
    display: block;
    margin-top: 0.25rem;
    min-height: 2.5rem;
    border: 1px solid #9ca3af;
    border-radius: 0.25rem;
    background: #fff;
    padding: 0.5rem 0.75rem;
    color: #1f2937;
  }

  .history-button {
    min-height: 2.5rem;
    border: 1px solid #9ca3af;
    border-radius: 0.25rem;
    background: #fff;
    padding: 0.5rem 1rem;
    color: #1f2937;
    font-weight: 600;
  }

  .history-button:hover:not(:disabled) {
    background: #f3f4f6;
  }

  .history-button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .round-link {
    color: #1d4ed8;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .modal-backdrop {
    position: fixed;
    z-index: 50;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgb(17 24 39 / 0.65);
    padding: 1rem;
  }

  .modal-panel {
    width: min(100%, 72rem);
    overflow: hidden;
    border-radius: 0.5rem;
    background: #fff;
    box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.2);
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    border-bottom: 1px solid #d1d5db;
    padding: 1rem;
  }

  .history-cell {
    border-bottom: 1px solid #d1d5db;
    padding: 0.625rem 0.75rem;
    vertical-align: top;
  }

  .history-table {
    table-layout: fixed;
  }
</style>
