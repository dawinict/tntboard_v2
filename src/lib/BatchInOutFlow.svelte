<script lang="ts">
  import { rooturl } from "../aqtstore";
  import * as XLSX from "xlsx-js-style";
  import { CommonCodeCascade } from "./components/common";
  import BatchChainPager from "./components/BatchChainPager.svelte";
  import SourceFileContentModal from "./components/SourceFileContentModal.svelte";
  import { DEFAULT_PAGE_SIZE, PAGE_SIZES, USE_OPTIONS } from "./components/batchChain";
  import "./components/batchChain.css";

  type SourceSource = {
    logId: number | string;
    name: string;
    ext: string;
  };
  type FlowSide = {
    deptSeCd: string;
    deptSeNm: string | null;
    bizSeCd: string;
    bizSeNm: string | null;
    jobId: string;
    jobName: string | null;
    sourceName: string | null;
    sourceSources: SourceSource[];
    inFiles: string[];
    outFiles: string[];
    filePaths?: Record<string, string>;
  };
  type FlowPair = {
    chainId: string;
    leftStepSeq: number;
    rightStepSeq: number | null;
    sharedFiles: string[];
    reverseSharedFiles: string[];
    left: FlowSide;
    right: FlowSide | null;
  };
  type NextPosition = { chainId: string; stepSeq: number } | null;
  // 지금까지 받은 줄. next 가 null 이면 끝까지 받은 것
  type Found = { query: URLSearchParams; rows: FlowPair[]; keys: Set<string>; next: NextPosition; isStarted: boolean };
  type SearchConditions = {
    department: string;
    bizCode: string;
    connectionStatus: "all" | "connected" | "unconnected";
    jobName: string;
    inFileName: string;
    outFileName: string;
    sourceName: string;
  };

  const searchFields: { key: Exclude<keyof SearchConditions, "department" | "bizCode" | "connectionStatus">; label: string; placeholder: string; maxLength: number }[] = [
    { key: "jobName", label: "Job명", placeholder: "Job명 또는 ID", maxLength: 255 },
    { key: "inFileName", label: "IN파일명", placeholder: "입력 파일명", maxLength: 255 },
    { key: "outFileName", label: "OUT파일명", placeholder: "출력 파일명", maxLength: 255 },
    { key: "sourceName", label: "소스명", placeholder: "소스명", maxLength: 255 },
  ];

  let conditions: SearchConditions = {
    department: "",
    bizCode: "",
    connectionStatus: "connected",
    jobName: "",
    inFileName: "",
    outFileName: "",
    sourceName: "",
  };
  // ===== 설정 =====
  const SCREEN_TIME_MS = 10000; // 화면 조회가 이 시간을 넘으면 멈추고 찾은 것까지만 보여줌 (1000 = 1초)
  const EXCEL_TIME_MS = 60000; // 엑셀에 담을 줄을 찾는 최대 시간
  const EXCEL_MAX_ROWS = 50000; // 엑셀에 담는 최대 줄 수
  const EXCEL_READ_SIZE = 500; // 엑셀용으로 한 번에 요청하는 줄 수

  let useYn = "Y";
  let selectedSize = DEFAULT_PAGE_SIZE; // 고른 표시 건수. 조회를 눌러야 적용됨
  let size = selectedSize;
  let page = 1;
  let found: Found | null = null;
  let loading = false;
  let exporting = false;
  let timedOut = false;
  let errorMessage = "";
  let exportErrorMessage = "";
  let exportNotice = "";
  let lastRequestNo = 0;
  let listElement: HTMLDivElement;
  let showSourceContent = false;
  let selectedSourceLogId: number | string | null = null;
  let selectedSourceName = "";
  let selectedSourceExt = "";

  // 받은 줄 중 지금 페이지에 보여줄 줄
  $: pageRows = found?.rows.slice((page - 1) * size, page * size) ?? [];
  $: total = found?.rows.length ?? 0;
  $: hasMore = Boolean(found?.next);

  function buildQuery(): URLSearchParams {
    const query = new URLSearchParams({ useYn });
    for (const [key, value] of Object.entries(conditions)) {
      if (value.trim()) query.set(key, value.trim());
    }
    return query;
  }

  // 여러 체인에 똑같이 나오는 두 Job 은 한 번만 보여줌
  const pairKey = (pair: FlowPair) => `${pair.left.jobId}|${pair.right?.jobId ?? ""}`.toLowerCase();

  // 앞에서 받은 곳 다음부터 한 번 더 받아 새 묶음을 돌려줌
  async function readNext(old: Found, readSize: number): Promise<Found> {
    const query = new URLSearchParams(old.query);
    query.set("size", String(readSize));
    if (old.next) {
      query.set("afterChain", old.next.chainId);
      query.set("afterStep", String(old.next.stepSeq));
    }
    const response = await fetch(`${$rooturl}/batchchain/inout?${query}`);
    const body = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(body?.rows)) throw new Error(body?.message ?? "파일흐름 조회에 실패했습니다.");

    const keys = new Set(old.keys);
    const newRows = body.rows.filter((pair: FlowPair) => {
      const key = pairKey(pair);
      return !keys.has(key) && keys.add(key);
    });
    return { ...old, rows: [...old.rows, ...newRows], keys, next: body.next, isStarted: true };
  }

  const canReadMore = (old: Found) => !old.isStarted || old.next !== null;

  // 지금 페이지를 채우고 다음 페이지가 있는지 알 때까지 받음. 받는 대로 화면에 보여줌
  async function fillPage(start: Found) {
    const requestNo = ++lastRequestNo;
    const stopTime = Date.now() + SCREEN_TIME_MS;
    let current = start;
    loading = true;
    timedOut = false;
    errorMessage = "";
    try {
      while (canReadMore(current) && current.rows.length <= page * size) {
        if (Date.now() > stopTime) {
          timedOut = true;
          break;
        }
        current = await readNext(current, size);
        if (requestNo !== lastRequestNo) return;
        found = current;
      }
      page = Math.min(page, Math.max(1, Math.ceil(current.rows.length / size)));
    } catch (error) {
      if (requestNo !== lastRequestNo) return;
      errorMessage = error instanceof Error ? error.message : "파일흐름 조회에 실패했습니다.";
    } finally {
      if (requestNo === lastRequestNo) loading = false;
    }
  }

  function search() {
    page = 1;
    size = selectedSize;
    listElement?.scrollTo({ top: 0 });
    fillPage({ query: buildQuery(), rows: [], keys: new Set(), next: null, isStarted: false });
  }

  function movePage(nextPage: number) {
    page = nextPage;
    listElement?.scrollTo({ top: 0 });
    if (found) fillPage(found);
  }

  // 오류나 시간 제한으로 멈춘 곳부터 이어서 조회
  function continueSearch() {
    if (found) fillPage(found);
    else search();
  }

  // 엑셀에 담을 줄을 끝까지 받음. 화면에 이미 받은 줄은 다시 받지 않음
  async function readForExcel(start: Found): Promise<Found> {
    const stopTime = Date.now() + EXCEL_TIME_MS;
    let current = start;
    while (canReadMore(current) && current.rows.length < EXCEL_MAX_ROWS && Date.now() < stopTime) {
      current = await readNext(current, EXCEL_READ_SIZE);
    }
    return current;
  }

  function saveExcel(pairs: FlowPair[]) {
    const data = [
      ["앞 Job (OUT)", "", "", "", "", "", "다음 Job (IN)"],
      ["부서명", "업무코드", "JOB명", "소스명", "IN", "OUT", "업무코드", "JOB명", "소스명", "IN", "OUT"],
      ...pairs.map((pair) => [pair.left.deptSeNm || pair.left.deptSeCd || "–", ...excelCells(pair.left), ...excelCells(pair.right)]),
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    worksheet["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
      { s: { r: 0, c: 6 }, e: { r: 0, c: 10 } },
    ];
    worksheet["!cols"] = [18, 14, 28, 30, 30, 30, 14, 28, 30, 30, 30].map((wch) => ({ wch }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "배치IN_OUT파일흐름");
    const now = new Date();
    const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    XLSX.writeFile(workbook, `배치IN_OUT파일흐름_${date}.xlsx`);
  }

  // Job 하나의 업무코드 ~ OUT 칸. 다음 Job 이 없으면 모두 "–"
  function excelCells(side: FlowSide | null): string[] {
    if (!side) return ["–", "–", "–", "–", "–"];
    const fileCell = (files: string[]) => files.map(fileLabel).join("\n") || "–";
    return [businessLabel(side), side.jobId, side.sourceName || "–", fileCell(side.inFiles), fileCell(side.outFiles)];
  }

  async function downloadExcel() {
    if (exporting || !found?.rows.length) return;
    exporting = true;
    exportErrorMessage = "";
    exportNotice = "";
    try {
      const all = await readForExcel(found);
      const pairs = all.rows.slice(0, EXCEL_MAX_ROWS);
      saveExcel(pairs);
      const isCut = canReadMore(all) || all.rows.length > EXCEL_MAX_ROWS;
      if (isCut) exportNotice = `데이터가 많아 앞의 ${pairs.length}개만 엑셀에 담았습니다. 검색조건을 더 넣으면 나머지도 받을 수 있습니다.`;
    } catch (error) {
      exportErrorMessage = error instanceof Error ? error.message : "엑셀 다운로드에 실패했습니다.";
    } finally {
      exporting = false;
    }
  }

  const fileLabel = (file: string) => file.split("/").pop() || file;
  const fileTitle = (side: FlowSide, file: string) => {
    const path = side.filePaths?.[file];
    return path ? `${file} → ${path}` : file;
  };
  const fileClass = (file: string, sharedFiles: string[], colorOffset: number) => {
    const sharedIndex = sharedFiles.findIndex((sharedFile) => sharedFile.trim().toLowerCase() === file.trim().toLowerCase());
    return sharedIndex < 0 ? "" : `io-file-connected io-connection-${(colorOffset + sharedIndex) % 10}`;
  };
  const rowKey = (pair: FlowPair) => `${pair.chainId}:${pair.leftStepSeq}:${pair.rightStepSeq ?? "end"}`;
  const businessLabel = (side: FlowSide) => side.bizSeCd.trim() || "–";

  function showSourceFile(source: SourceSource) {
    selectedSourceLogId = source.logId;
    selectedSourceName = source.name;
    selectedSourceExt = source.ext;
    showSourceContent = true;
  }
  search();
</script>

<section class="bc-page">
  <header>
    <h1 class="bc-title">배치별 In/Out 파일목록</h1>
    <p class="bc-sum">
      {#if found}<b>표시 Job 흐름 {total}개{hasMore ? " 이상" : ""}</b> · {/if}
      체인 순서에 따라 인접 Job을 파일 연결 여부와 관계없이 표시합니다.
    </p>
  </header>

  <form class="io-search" on:submit|preventDefault={search}>
    <div class="io-search-title">검색조건</div>
    <div class="io-search-fields">
      <div class="io-search-code">
        <CommonCodeCascade
          parentCategory="divCd"
          childCategory="bizDiv"
          parentLabel="부서명"
          childLabel="업무코드"
          parentPlaceholder="부서 선택"
          childPlaceholder="전체 업무코드"
          labelClassName="block min-w-0 text-sm font-medium text-gray-700"
          selectClassName="min-h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-4 py-2.5 text-sm text-gray-900 shadow-sm transition focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400"
          optionClassName="bg-white text-gray-900"
          bind:parentValue={conditions.department}
          bind:childValue={conditions.bizCode}
        />
      </div>
      <label>
        <span>연결상태</span>
        <select bind:value={conditions.connectionStatus}>
          <option value="all">전체</option>
          <option value="connected">연결</option>
          <option value="unconnected">미연결</option>
        </select>
      </label>
      {#each searchFields as field (field.key)}
        <label>
          <span>{field.label}</span>
          <input
            type="search"
            maxlength={field.maxLength}
            placeholder={field.placeholder}
            bind:value={conditions[field.key]}
          />
        </label>
      {/each}
      <label>
        <span>사용여부</span>
        <select bind:value={useYn}>
          {#each USE_OPTIONS as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label>
        <span>표시 건수</span>
        <select bind:value={selectedSize}>
          {#each PAGE_SIZES as pageSize}
            <option value={pageSize}>{pageSize}개</option>
          {/each}
        </select>
      </label>
      <button type="submit" class="io-search-button">조회</button>
      <button
        type="button"
        class="io-export-button"
        disabled={loading || exporting || !total}
        on:click={downloadExcel}
      >{exporting ? "엑셀 생성 중..." : "엑셀 다운로드"}</button>
    </div>
  </form>

  {#if exportErrorMessage}
    <div class="bc-error" role="alert">
      <span>{exportErrorMessage}</span>
      <button type="button" on:click={downloadExcel}>다시 다운로드</button>
    </div>
  {/if}

  {#if exportNotice}
    <div class="bc-error" role="status"><span>{exportNotice}</span></div>
  {/if}

  {#if timedOut}
    <div class="bc-error" role="status">
      <span>데이터가 많아 앞부분만 찾은 결과입니다. 검색조건을 더 넣어 주세요.</span>
      <button type="button" on:click={continueSearch}>이어서 조회</button>
    </div>
  {/if}

  {#if errorMessage}
    <div class="bc-error" role="alert">
      <span>{errorMessage}</span>
      <button type="button" on:click={continueSearch}>다시 조회</button>
    </div>
  {/if}

  <div class="io-table-wrap" class:is-loading={loading && !pageRows.length} bind:this={listElement}>
    {#if pageRows.length}
      <table class="io-table">
        <thead>
          <tr class="io-group-head">
            <th colspan="6">앞 Job (OUT)</th>
            <th colspan="5">다음 Job (IN)</th>
          </tr>
          <tr>
            <th scope="col">부서명</th>
            <th scope="col">업무코드</th>
            <th scope="col">JOB명</th>
            <th scope="col">소스명</th>
            <th scope="col">IN</th>
            <th scope="col">OUT</th>
            <th scope="col" class="io-right-head io-right-start">업무코드</th>
            <th scope="col" class="io-right-head">JOB명</th>
            <th scope="col" class="io-right-head">소스명</th>
            <th scope="col" class="io-right-head">IN</th>
            <th scope="col" class="io-right-head">OUT</th>
          </tr>
        </thead>
        <tbody>
          {#each pageRows as pair (rowKey(pair))}
            <tr title={`체인 ${pair.chainId}`}>
              <td>{pair.left.deptSeNm || pair.left.deptSeCd || "–"}</td>
              <td>{businessLabel(pair.left)}</td>
              <td class="io-job">{pair.left.jobId}</td>
              <td>{@render sourceNameList(pair.left)}</td>
              <td>{@render fileList(pair.left, pair.left.inFiles, pair.reverseSharedFiles, pair.leftStepSeq)}</td>
              <td>{@render fileList(pair.left, pair.left.outFiles, pair.sharedFiles, pair.leftStepSeq - 1)}</td>
              {#if pair.right}
                <td class="io-right-cell io-right-start">{businessLabel(pair.right)}</td>
                <td class="io-right-cell io-job">{pair.right.jobId}</td>
                <td class="io-right-cell">{@render sourceNameList(pair.right)}</td>
                <td class="io-right-cell">{@render fileList(pair.right, pair.right.inFiles, pair.sharedFiles, pair.leftStepSeq - 1)}</td>
                <td class="io-right-cell">{@render fileList(pair.right, pair.right.outFiles, pair.reverseSharedFiles, pair.leftStepSeq)}</td>
              {:else}
                <td class="io-right-cell io-right-start"><span class="io-none">–</span></td>
                <td class="io-right-cell"><span class="io-none">–</span></td>
                <td class="io-right-cell"><span class="io-none">–</span></td>
                <td class="io-right-cell"><span class="io-none">–</span></td>
                <td class="io-right-cell"><span class="io-none">–</span></td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    {:else if loading}
      <p class="bc-empty">조회 중입니다.</p>
    {:else}
      <p class="bc-empty">{found ? "조건에 맞는 Job 흐름이 없습니다." : ""}</p>
    {/if}
  </div>

  <BatchChainPager
    {page}
    {size}
    {total}
    rowCount={pageRows.length}
    numbered={true}
    {hasMore}
    onMove={movePage}
  />
</section>

<SourceFileContentModal
  bind:open={showSourceContent}
  logId={selectedSourceLogId}
  fileName={selectedSourceName}
  fileExt={selectedSourceExt}
/>

{#snippet fileList(side: FlowSide, files: string[], sharedFiles: string[] = [], colorOffset = 0)}
  {#if files.length}
    <ul class="io-files">
      {#each files as file}
        <li class={fileClass(file, sharedFiles, colorOffset)} title={fileTitle(side, file)}>{fileLabel(file)}</li>
      {/each}
    </ul>
  {:else}
    <span class="io-none">–</span>
  {/if}
{/snippet}

{#snippet sourceNameList(side: FlowSide)}
  {#if side.sourceSources?.length}
    <div class="io-source-list">
      {#each side.sourceSources as source (source.logId)}
        <button type="button" on:click={() => showSourceFile(source)}>{source.name}</button>
      {/each}
    </div>
  {:else}
    {side.sourceName || "–"}
  {/if}
{/snippet}

<style>
  .io-search {
    flex: none;
    margin: 14px 0 10px;
    padding: 12px;
    border: 1px solid rgb(var(--c-line));
    border-radius: 12px;
    background: rgb(var(--c-card));
  }

  .io-search-title {
    margin-bottom: 10px;
    font-weight: 700;
  }

  .io-search-code {
    grid-column: span 2;
  }

  .io-search-fields {
    display: grid;
    grid-template-columns: repeat(6, minmax(120px, 1fr));
    gap: 10px;
    align-items: end;
  }

  .io-search-fields label {
    display: grid;
    gap: 4px;
    min-width: 0;
    color: rgb(var(--c-ink2));
    font-size: var(--f-label);
    font-weight: 600;
  }

  .io-search-fields input,
  .io-search-fields select {
    width: 100%;
    height: var(--h-input);
    padding: 0 var(--p-input);
    border-radius: var(--r-input);
    background: rgb(var(--c-soft));
    color: rgb(var(--c-ink));
    font-size: var(--f-body);
    font-weight: 400;
  }

  .io-search-fields input::placeholder {
    color: rgb(var(--c-ink3));
  }

  .io-search-button {
    justify-self: start;
    min-width: var(--w-button);
    height: var(--h-button);
    padding: 2px var(--p-button);
    border-radius: var(--r-button);
    background: #3182f6;
    color: #fff;
    font-size: var(--f-body);
    font-weight: 600;
    line-height: 1.252;
    white-space: nowrap;
  }

  .io-export-button {
    grid-column: 6;
    justify-self: end;
    min-width: var(--w-button);
    height: var(--h-button);
    padding: 2px var(--p-button);
    border-radius: var(--r-button);
    background: #15803d;
    color: #fff;
    font-size: var(--f-body);
    font-weight: 600;
    line-height: 1.252;
    white-space: nowrap;
  }

  .io-export-button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .io-table-wrap {
    flex: 1;
    min-height: 0;
    overflow: auto;
    border: 1px solid rgb(var(--c-line));
    border-radius: 12px;
  }

  .io-table-wrap.is-loading {
    opacity: 0.6;
  }

  .io-table {
    width: 100%;
    min-width: 1320px;
    border-collapse: separate;
    border-spacing: 0;
    text-align: left;
  }

  .io-table th,
  .io-table td {
    padding: 9px 10px;
    border-right: 1px solid rgb(var(--c-line));
    border-bottom: 1px solid rgb(var(--c-line));
    vertical-align: top;
  }

  .io-table th:last-child,
  .io-table td:last-child {
    border-right: 0;
  }

  .io-table th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: rgb(var(--c-soft));
    color: rgb(var(--c-ink2));
    font-weight: 600;
    white-space: nowrap;
  }

  .io-table .io-group-head th {
    top: 0;
    background: rgb(var(--c-button));
    text-align: center;
  }

  .io-table thead tr:nth-child(2) th {
    top: 38px;
  }

  .io-table .io-right-head {
    background: #eff6ff;
    color: #1e40af;
  }

  .io-table .io-right-cell {
    background: rgba(37, 99, 235, 0.06);
  }

  .io-table .io-right-start {
    border-left: 2px solid rgba(37, 99, 235, 0.35);
  }

  .io-table tbody tr:hover .io-right-cell {
    background: rgba(37, 99, 235, 0.12);
  }

  .io-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .io-table tbody tr:hover {
    background: rgb(var(--c-row-hover));
  }

  .io-job {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .io-source-list {
    display: grid;
    gap: 3px;
  }

  .io-source-list button {
    padding: 0;
    color: #1d4ed8;
    text-align: left;
    text-decoration: underline;
    text-decoration-style: dotted;
    text-underline-offset: 2px;
  }

  .io-files {
    display: grid;
    gap: 3px;
    min-width: 120px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .io-files li {
    padding: 2px 5px;
    border-radius: 5px;
    overflow-wrap: anywhere;
  }

  .io-files li.io-file-connected {
    border: 1px solid currentColor;
    font-weight: 600;
  }

  .io-files li.io-connection-0 {
    background: #dbeafe;
    color: #1d4ed8;
  }

  .io-files li.io-connection-1 {
    background: #ede9fe;
    color: #6d28d9;
  }

  .io-files li.io-connection-2 {
    background: #fce7f3;
    color: #be185d;
  }

  .io-files li.io-connection-3 {
    background: #ffedd5;
    color: #c2410c;
  }

  .io-files li.io-connection-4 {
    background: #fef3c7;
    color: #a16207;
  }

  .io-files li.io-connection-5 {
    background: #ccfbf1;
    color: #0f766e;
  }

  .io-files li.io-connection-6 {
    background: #fee2e2;
    color: #b91c1c;
  }

  .io-files li.io-connection-7 {
    background: #e0e7ff;
    color: #4338ca;
  }

  .io-files li.io-connection-8 {
    background: #ecfccb;
    color: #4d7c0f;
  }

  .io-files li.io-connection-9 {
    background: #fae8ff;
    color: #a21caf;
  }

  .io-none {
    color: rgb(var(--c-ink3));
  }

  @media (max-width: 1200px) {
    .io-search-fields {
      grid-template-columns: repeat(3, minmax(130px, 1fr));
    }
  }

  @media (max-width: 760px) {
    .io-search-fields {
      grid-template-columns: repeat(2, minmax(130px, 1fr));
    }
  }

  @media (max-width: 520px) {
    .io-search-fields {
      grid-template-columns: 1fr;
    }

    .io-search-code {
      grid-column: span 1;
    }
  }
</style>
