<script lang="ts">
  import { onMount } from "svelte";
  // 이관결과(IN)와 이관이력(OUT)이 함께 쓰는 화면. 두 메뉴의 차이는 io 와 title 뿐임
  import { rooturl } from "../../aqtstore";
  import * as XLSX from "xlsx-js-style";

  export let io: "IN" | "OUT"; // 보여 줄 파일 구분
  export let title: string; // 예: "이관 이력 (OUT 파일)"

  // 파일 상세에 보이는 구분 이름
  const IO_NAMES: Record<string, string> = { IN: "IN", OUT: "OUT", NONE: "구분 없음" };
  // 이 폴더의 파일은 연습용 샘플이고 IN/OUT 도 지어낸 값이라 "(예시)"를 붙임
  const SAMPLE_PATH = "/sample/trns_hist/";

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
    io: string;
  };

  // 왼쪽 목록 한 줄: 이관일자와 그날의 이력 수
  type TransferDay = { trns_dt: string; count: number };

  let transferTypes: TransferType[] = [];
  let businessCodes: TransferType[] = [];
  let transferDate = ""; // YYYY-MM-DD. 비우면 전체 날짜
  let searchedDate = ""; // 마지막으로 조회한 날짜. 날짜 칸만 고치고 조회하지 않았을 때 제목이 먼저 바뀌지 않게 따로 둠
  let transferDays: TransferDay[] = [];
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
  let withNone = false; // true: IN/OUT 구분이 없는 파일도 함께 보기
  let noneCount = 0; // 구분이 없는 파일 수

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

  function ioName(detail: TransferDetail) {
    const name = IO_NAMES[detail.io];
    return detail.file_path.startsWith(SAMPLE_PATH) ? `${name} (예시)` : name;
  }

  // 모든 이력 조회에 붙는 조건
  function ioParams() {
    return new URLSearchParams({ io, with_none: withNone ? "Y" : "N" });
  }

  async function loadNoneCount() {
    try {
      const counts = await fetchJson(`${apiBaseUrl()}/trnshistory/io_counts`);
      noneCount = counts.NONE;
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "구분 없는 파일 수 조회 중 오류가 발생했습니다.";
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

  // 이관 이력에는 차수가 없어서, 왼쪽 목록은 이력이 있는 이관일자로 만듦 (최근 날짜가 위)
  async function loadTransferDays() {
    try {
      const allHistories: TransferMaster[] = await fetchJson(`${apiBaseUrl()}/trnshistory?${ioParams()}`);
      const countByDate = new Map<string, number>();
      allHistories.forEach((row) => countByDate.set(row.trns_dt, (countByDate.get(row.trns_dt) ?? 0) + 1));
      transferDays = [...countByDate].map(([trns_dt, count]) => ({ trns_dt, count }));
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "이관일자 목록 조회 중 오류가 발생했습니다.";
    }
  }

  function selectDay(day: TransferDay) {
    if (loadingHistory) return; // 조회 중에 또 누르면 늦게 온 답이 섞일 수 있음
    transferDate = formatDate(day.trns_dt);
    searchHistory();
  }

  // 조회 버튼: 새로 쌓인 이관일자도 왼쪽에 보이도록 목록을 함께 읽음
  function searchAll() {
    searchHistory();
    loadTransferDays();
  }

  // 화면을 열면 가장 최근 이관일의 이력을 바로 보여 줌
  async function openLatestDay() {
    await loadTransferDays();
    if (transferDays.length > 0) selectDay(transferDays[0]);
  }

  async function searchHistory() {
    errorMessage = "";
    loadingHistory = true;
    searchedDate = transferDate;
    selectedHistory = null;
    details = [];
    selectedHistoryKeys = [];
    try {
      const params = ioParams();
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
    XLSX.utils.book_append_sheet(workbook, worksheet, title);
    XLSX.writeFile(workbook, `${title}_${selectedHistories.length}건.xlsx`);
  }

  function downloadDetailsExcel() {
    if (!selectedHistory || !details.length) return;

    const data = [
      ["순번", "구분", "파일명", "확장자", "파일경로", "이관완료", "등록일시"],
      ...details.map((detail) => [
        detail.seq,
        ioName(detail),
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
      `${title}_파일상세_${selectedHistory.trns_dt}_${selectedHistory.trns_se}_${selectedHistory.trns_deg}회차.xlsx`,
    );
  }

  async function openDetails(row: TransferMaster) {
    selectedHistory = row;
    loadingDetails = true;
    errorMessage = "";
    try {
      const params = ioParams();
      params.set("trns_dt", row.trns_dt);
      params.set("trns_se", row.trns_se);
      params.set("trns_deg", String(row.trns_deg));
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
    loadNoneCount();
    openLatestDay();
  });
</script>

<!-- 폭 1024px 미만(휴대폰)에서는 목록이 위, 이력이 아래로 옴 (theme.css 의 fit-lg) -->
<div class="fit-page fit-lg mx-auto w-10/12 p-3">
  <div class="fit-row flex justify-between">
  <div class="fit-side day-list bg-gray-700 rounded-lg flex-wrap p-3">
    <div class="flex mb-3 border rounded border-zinc-600 text-zinc-100 bg-lime-600">
      <label class="px-3 w-full py-2 border-r border-l bg-lime-600 border-zinc-600">이관일자 목록</label>
    </div>
    <div class="flex border rounded border-zinc-600 text-zinc-100">
      <label class="px-3 w-3/5 py-2 border-r border-l border-zinc-600">이관일자</label>
      <label class="px-3 w-2/5 py-2 border-r border-l border-zinc-600">이력</label>
    </div>
    {#each transferDays as day (day.trns_dt)}
      {@const isSelected = formatDate(day.trns_dt) === searchedDate}
      <div class="flex mb-3 border rounded border-zinc-600 text-zinc-100" on:click={() => selectDay(day)}>
        <label class="px-3 w-3/5 py-2 border-r border-l bg-zinc-700 border-zinc-600 {isSelected ? 'text-yellow-100' : ''}">{formatDate(day.trns_dt)}</label>
        <input type="text" class="w-2/5 pl-3 border-r bg-zinc-700 border-zinc-600 {isSelected ? 'text-yellow-100' : ''}" value="{day.count}건" readonly />
      </div>
    {/each}
  </div>

  <section class="fit-card day-history rounded-lg bg-gray-700">
    <header class="flex items-center border-b-2 border-gray-500 text-yellow-100">
      <h1 class="w-3/5 p-3 text-2xl tracking-tight">{searchedDate || "전체"} {title}</h1>
      <p class="w-2/5 p-3 text-end">조회 {histories.length}건</p>
    </header>

    <div class="q-bar mx-3">
      <label class="q-pill">
        이관일
        <input type="date" bind:value={transferDate} />
      </label>
      <select class="q-select" aria-label="이관구분" bind:value={transferType} disabled={loadingTypes}>
        <option value="">이관구분 전체</option>
        {#each transferTypes as type (type.code_id)}
          <option value={type.code_id}>{type.code_nm} ({type.code_id})</option>
        {/each}
      </select>
      <select class="q-select" aria-label="업무코드" bind:value={businessCode} disabled={loadingTypes}>
        <option value="">업무코드 전체</option>
        {#each businessCodes as code (code.code_id)}
          <option value={code.code_id}>{code.code_nm} ({code.code_id})</option>
        {/each}
      </select>
      <label class="q-pill">
        <input type="checkbox" bind:checked={withNone} on:change={searchAll} disabled={loadingHistory} />
        구분 없는 파일도 보기
      </label>
      <button class="q-submit" on:click={searchAll} disabled={loadingHistory}>
        {loadingHistory ? "조회 중..." : "조회"}
      </button>
      <div class="q-actions">
      <button class="q-btn" on:click={downloadExcel} disabled={!selectedHistoryKeys.length || loadingHistory}>
        엑셀 다운로드{selectedHistoryKeys.length ? ` (${selectedHistoryKeys.length}건)` : ""}
      </button>
      </div>
    </div>

    {#if noneCount > 0}
      <p class="mx-3 text-sm text-zinc-100">
        IN/OUT 구분이 없는 파일이 {noneCount.toLocaleString()}건 있습니다. 지금 화면에 {withNone ? "함께 나옵니다." : "나오지 않습니다."}
      </p>
    {/if}

    {#if errorMessage}
      <p class="mx-3 mb-3 rounded bg-red-100 p-3 text-red-800" role="alert">{errorMessage}</p>
    {/if}

    <div class="fit-body m-3 overflow-auto rounded-lg bg-gray-100">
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
            <tr><td class="history-cell text-center" colspan="8">조회된 {io} 파일 이력이 없습니다.</td></tr>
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
</div>

{#if selectedHistory}
  <div
    class="pop-overlay"
    role="presentation"
    on:click={(event) => {
      if (event.target === event.currentTarget) closeDetails();
    }}
  >
    <section class="pop is-full" role="dialog" aria-modal="true" aria-labelledby="history-modal-title">
      <header>
        <div>
          <h2 id="history-modal-title">이관 파일 상세</h2>
          <p class="pop-sub">
            {formatDate(selectedHistory.trns_dt)} · {codeName(selectedHistory.trns_se)}
            · {selectedHistory.trns_deg}회차 · 총 {selectedHistory.file_count}건
          </p>
        </div>
        <div class="pop-head-tools">
          <button class="pop-btn is-small" on:click={downloadDetailsExcel} disabled={loadingDetails || !details.length}>
            상세 엑셀 다운로드{details.length ? ` (${details.length}건)` : ""}
          </button>
          <button class="pop-close" aria-label="상세 팝업 닫기" on:click={closeDetails}>×</button>
        </div>
      </header>
      <div class="pop-body is-table mb-5">
        {#if loadingDetails}
          <p class="pop-none">파일 상세 조회 중...</p>
        {:else if details.length === 0}
          <p class="pop-none">등록된 파일 상세 이력이 없습니다.</p>
        {:else}
          <table class="w-full">
            <thead>
              <tr>
                <th>순번</th>
                <th>구분</th>
                <th>파일명</th>
                <th>확장자</th>
                <th>파일경로</th>
                <th>이관완료</th>
                <th>등록일시</th>
              </tr>
            </thead>
            <tbody>
              {#each details as detail (detail.seq)}
                <tr>
                  <td>{detail.seq}</td>
                  <td class="whitespace-nowrap">{ioName(detail)}</td>
                  <td>{detail.file_nm}</td>
                  <td>{detail.file_ext}</td>
                  <td class="break-all">{detail.file_path}</td>
                  <td>{detail.trns_cmpt_yn}</td>
                  <td>{detail.reg_dt}</td>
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
  /* 왼쪽 이관일자 목록과 오른쪽 이력의 폭 */
  .day-list { width: 25%; }
  .day-history { width: 75%; margin: 0 0.5rem; }
  /* 휴대폰처럼 좁으면 위아래로 놓고, 목록이 길어도 화면의 40% 까지만 차지 */
  @media (max-width: 1023px) {
    .day-list { width: 100%; max-height: 40vh; margin-bottom: 0.75rem; }
    .day-history { width: 100%; margin: 0; }
  }

  .round-link {
    color: rgb(var(--c-blue));
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .history-cell {
    border-bottom: 1px solid rgb(var(--c-line));
    padding: 0.625rem 0.75rem;
    vertical-align: top;
  }

  .history-table {
    table-layout: fixed;
    min-width: 760px; /* 좁은 화면에서 글자가 겹치지 않고 옆으로 밀어 볼 수 있게 */
  }
</style>
