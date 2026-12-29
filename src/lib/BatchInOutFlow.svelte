<script lang="ts">
  import { rooturl } from "../aqtstore";
  import * as XLSX from "xlsx-js-style";
  import { CommonCodeCascade } from "./components/common";
  import BatchChainPager from "./components/BatchChainPager.svelte";
  import { DEFAULT_PAGE_SIZE, PAGE_SIZES, USE_OPTIONS } from "./components/batchChain";
  import "./components/batchChain.css";

  type FlowSide = {
    deptSeCd: string;
    deptSeNm: string | null;
    bizSeCd: string;
    bizSeNm: string | null;
    jobId: string;
    jobName: string | null;
    sourceName: string | null;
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
  type PageResult = { total: number; hasMore: boolean; timedOut: boolean; page: number; size: number; rows: FlowPair[] };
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
  let useYn = "Y";
  let size = DEFAULT_PAGE_SIZE;
  let page = 1;
  let result: PageResult | null = null;
  let loading = false;
  let exporting = false;
  let errorMessage = "";
  let exportErrorMessage = "";
  let exportNotice = "";
  let lastRequestNo = 0;
  let appliedQuery = new URLSearchParams();
  let listElement: HTMLDivElement;

  function buildQuery(): URLSearchParams {
    const query = new URLSearchParams({ useYn, page: String(page), size: String(size) });
    for (const [key, value] of Object.entries(conditions)) {
      if (key === "connectionStatus" && value === "all") continue;
      if (value.trim()) query.set(key, value.trim());
    }
    return query;
  }

  async function load() {
    const requestNo = ++lastRequestNo;
    loading = true;
    errorMessage = "";
    try {
      const query = buildQuery();
      const response = await fetch(`${$rooturl}/batchchain/inout?${query}`);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message ?? "파일흐름 조회에 실패했습니다.");
      if (requestNo !== lastRequestNo) return;
      result = body;
      appliedQuery = new URLSearchParams(query);
      await backToLastPage(result?.total ?? 0);
    } catch (error) {
      if (requestNo !== lastRequestNo) return;
      errorMessage = error instanceof Error ? error.message : "파일흐름 조회에 실패했습니다.";
    } finally {
      if (requestNo === lastRequestNo) loading = false;
    }
  }

  async function backToLastPage(total: number) {
    const lastPage = Math.max(1, Math.ceil(total / size));
    if (page <= lastPage) return;
    page = lastPage;
    await load();
  }

  function search() {
    page = 1;
    load();
  }

  function movePage(nextPage: number) {
    page = nextPage;
    listElement?.scrollTo({ top: 0 });
    load();
  }

  async function downloadExcel() {
    if (exporting || !result?.total) return;
    exporting = true;
    exportErrorMessage = "";
    exportNotice = "";
    try {
      const query = new URLSearchParams(appliedQuery);
      query.delete("page");
      query.delete("size");
      const response = await fetch(`${$rooturl}/batchchain/inout/export?${query}`);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message ?? "엑셀 다운로드용 조회에 실패했습니다.");
      if (!Array.isArray(body?.rows)) throw new Error("엑셀 다운로드 응답 형식이 올바르지 않습니다.");

      const pairs = body.rows as FlowPair[];
      const data = [
        ["앞 Job (OUT)", "", "", "", "", "", "다음 Job (IN)"],
        ["부서명", "업무코드", "JOB명", "소스명", "IN", "OUT", "업무코드", "JOB명", "소스명", "IN", "OUT"],
        ...pairs.map((pair) => [
          pair.left.deptSeNm || pair.left.deptSeCd || "–",
          businessLabel(pair.left),
          pair.left.jobId,
          pair.left.sourceName || "–",
          pair.left.inFiles.map(fileLabel).join("\n") || "–",
          pair.left.outFiles.map(fileLabel).join("\n") || "–",
          pair.right ? businessLabel(pair.right) : "–",
          pair.right?.jobId ?? "–",
          pair.right?.sourceName || "–",
          pair.right?.inFiles.map(fileLabel).join("\n") || "–",
          pair.right?.outFiles.map(fileLabel).join("\n") || "–",
        ]),
      ];
      const worksheet = XLSX.utils.aoa_to_sheet(data);
      worksheet["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
        { s: { r: 0, c: 6 }, e: { r: 0, c: 10 } },
      ];
      worksheet["!cols"] = [
        { wch: 18 }, { wch: 14 }, { wch: 28 }, { wch: 30 }, { wch: 30 }, { wch: 30 },
        { wch: 14 }, { wch: 28 }, { wch: 30 }, { wch: 30 }, { wch: 30 },
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "배치IN_OUT파일흐름");
      const now = new Date();
      const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
      XLSX.writeFile(workbook, `배치IN_OUT파일흐름_${date}.xlsx`);
      if (body.isCut) exportNotice = `데이터가 많아 앞의 ${pairs.length}개만 엑셀에 담았습니다. 검색조건을 더 넣으면 나머지도 받을 수 있습니다.`;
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
  load();
</script>

<section class="bc-page">
  <header>
    <h1 class="bc-title">배치IN/OUT파일흐름</h1>
    <p class="bc-sum">
      {#if result}<b>표시 Job 흐름 {result.total}개{result.hasMore ? " 이상" : ""}</b> · {/if}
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
        <select bind:value={size}>
          {#each PAGE_SIZES as pageSize}
            <option value={pageSize}>{pageSize}개</option>
          {/each}
        </select>
      </label>
      <button type="submit" class="io-search-button">조회</button>
      <button
        type="button"
        class="io-export-button"
        disabled={loading || exporting || !result?.total}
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

  {#if result?.timedOut}
    <div class="bc-error" role="status">
      <span>데이터가 많아 앞부분만 찾은 결과입니다. 검색조건을 더 넣어 주세요.</span>
    </div>
  {/if}

  {#if errorMessage}
    <div class="bc-error" role="alert">
      <span>{errorMessage}</span>
      <button type="button" on:click={load}>다시 조회</button>
    </div>
  {/if}

  <div class="io-table-wrap" class:is-loading={loading && result} bind:this={listElement}>
    {#if result?.rows.length}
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
          {#each result.rows as pair (rowKey(pair))}
            <tr title={`체인 ${pair.chainId}`}>
              <td>{pair.left.deptSeNm || pair.left.deptSeCd || "–"}</td>
              <td>{businessLabel(pair.left)}</td>
              <td class="io-job">{pair.left.jobId}</td>
              <td>{pair.left.sourceName || "–"}</td>
              <td>{@render fileList(pair.left, pair.left.inFiles, pair.reverseSharedFiles, pair.leftStepSeq)}</td>
              <td>{@render fileList(pair.left, pair.left.outFiles, pair.sharedFiles, pair.leftStepSeq - 1)}</td>
              {#if pair.right}
                <td class="io-right-cell io-right-start">{businessLabel(pair.right)}</td>
                <td class="io-right-cell io-job">{pair.right.jobId}</td>
                <td class="io-right-cell">{pair.right.sourceName || "–"}</td>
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
      <p class="bc-empty">{result ? "조건에 맞는 Job 흐름이 없습니다." : ""}</p>
    {/if}
  </div>

  <BatchChainPager
    {page}
    {size}
    total={result?.total ?? 0}
    rowCount={result?.rows.length ?? 0}
    numbered={true}
    hasMore={result?.hasMore ?? false}
    onMove={movePage}
  />
</section>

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
