<script lang="ts">
  import { rooturl } from "../aqtstore";
  import SourceFileContentModal from "./components/SourceFileContentModal.svelte";

  // ---------- 타입 ----------
  type Step = { stepSeq: number; jobId: string; useYn: string; updDt: string };
  type ChainRow = { chainId: string; stepCnt: number; updDt: string; steps: Step[] };
  type PageResult = { total: number; totalSteps: number; page: number; size: number; rows: ChainRow[] };
  type RelatedFile = { type: string; name: string; via?: string; resolved?: boolean; logId?: string; path?: string };
  type RelatedTable = { name: string; access: string; via?: string };
  type ScriptSource = { logId: string; name: string; bizSeCd: string; servers: string };
  type RelatedInfo = { jobId: string; scripts?: ScriptSource[]; files: RelatedFile[]; tables: RelatedTable[]; source: string; collected?: number };
  type RelatedState = { status: "loading" | "ok" | "error"; data?: RelatedInfo; message?: string };
  type SortKey = "chain" | "cnt" | "upd";

  const PAGE_SIZES = [10, 30, 50, 100, 300, 500]; // 서버(servers/cntr/batchChain.js)의 PAGE_SIZES 와 같아야 함
  const FILE_TYPE_CLASS: Record<string, string> = {
    SQL: "bg-cyan-700",
    SQL_TEXT: "bg-cyan-900",
    TS: "bg-blue-700",
    C: "bg-indigo-700",
    SH: "bg-teal-700",
    IN: "bg-green-800",
    OUT: "bg-amber-800",
    CTL: "bg-violet-600",
    DAT: "bg-gray-500",
  };
  // 서버가 주는 종류 코드 → 화면 표시 이름 (없으면 코드 그대로)
  const FILE_TYPE_LABEL: Record<string, string> = {
    SQL_TEXT: "SQL문",
    IN: "입력",
    OUT: "출력",
  };

  // ---------- 조회 조건 / 정렬 / 페이지 ----------
  let chainId = "";
  let jobId = "";
  let useYn = "Y";
  let size = 10;
  let sortKey: SortKey = "upd"; // 기본: 수정일자 최신순 (머리글을 눌러 변경)
  let sortDir: "asc" | "desc" = "desc";
  let page = 1;

  // ---------- 조회 결과 ----------
  let result: PageResult | null = null;
  let loading = false;
  let errorMessage = "";
  let appliedJobId = ""; // 마지막으로 조회한 조건 (입력 중인 값과 분리해 화면이 흔들리지 않게 함)
  let appliedUseYn = "Y";
  let requestSeq = 0; // 늦게 도착한 이전 응답이 최신 화면을 덮어쓰지 않게 하는 번호

  // ---------- 펼침 상태 ----------
  let openChains = new Set<string>(); // 열린 체인
  let picked: Record<string, Set<string>> = {}; // 체인별로 연관정보를 펼친 스크립트들
  let related: Record<string, RelatedState> = {}; // 연관정보 캐시 (키: 체인|스크립트)
  let closedSections = new Set<string>(); // 접어 둔 섹션 (키: 체인|스크립트|files)

  // ---------- 연관 파일 소스 보기 (rsync_terastream_logs.file_content) ----------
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

  $: total = result?.total ?? 0;
  $: totalPages = Math.max(1, Math.ceil(total / size));
  $: firstNo = total ? (page - 1) * size + 1 : 0;
  $: lastNo = result ? firstNo + result.rows.length - 1 : 0;
  $: pageItems = buildPageItems(page, totalPages);

  // 서버 요청이 하나라도 진행 중이면 로딩창을 띄움 (목록 조회·연관정보 조회 공통)
  let pending = 0;
  $: busy = pending > 0;

  async function getJson<T>(url: string): Promise<T> {
    pending += 1;
    try {
      const response = await fetch(url);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message ?? "요청에 실패했습니다.");
      return body as T;
    } finally {
      pending -= 1;
    }
  }

  async function load() {
    const seq = ++requestSeq;
    loading = true;
    errorMessage = "";
    try {
      const params = new URLSearchParams({
        useYn,
        sort: sortKey,
        dir: sortDir,
        page: String(page),
        size: String(size),
      });
      if (chainId.trim()) params.set("chainId", chainId.trim());
      if (jobId.trim()) params.set("jobId", jobId.trim());
      const data = await getJson<PageResult>(`${$rooturl}/batchchain?${params}`);
      if (seq !== requestSeq) return; // 더 최신 요청이 있으면 이 응답은 버림
      result = data;
      appliedJobId = jobId.trim();
      appliedUseYn = useYn;
      // 범위를 벗어난 페이지(예: 건수가 줄어듦)면 마지막 페이지로 이동해 다시 조회
      const lastPage = Math.max(1, Math.ceil(data.total / size));
      if (page > lastPage) {
        page = lastPage;
        await load();
      }
    } catch (error) {
      if (seq !== requestSeq) return;
      errorMessage = error instanceof Error ? error.message : "배치 체인 목록 조회에 실패했습니다.";
    } finally {
      if (seq === requestSeq) loading = false;
    }
  }

  // 조건이 바뀌면 1페이지부터
  function search() {
    page = 1;
    load();
  }

  function goPage(next: number) {
    if (next < 1 || next > totalPages || next === page) return;
    page = next;
    load();
  }

  // 머리글 클릭 정렬: 같은 열이면 방향 반전, 다른 열이면 기본 방향(체인ID 오름, 그 외 내림)
  function sortBy(key: SortKey) {
    sortDir = key === sortKey ? (sortDir === "asc" ? "desc" : "asc") : key === "chain" ? "asc" : "desc";
    sortKey = key;
    search();
  }

  // 머리글 화살표: sortKey/sortDir가 바뀔 때마다 다시 계산되도록 반응형($:)으로 둔다
  $: sortMarks = {
    chain: sortKey === "chain" ? (sortDir === "asc" ? "▲" : "▼") : "",
    cnt: sortKey === "cnt" ? (sortDir === "asc" ? "▲" : "▼") : "",
    upd: sortKey === "upd" ? (sortDir === "asc" ? "▲" : "▼") : "",
  };

  function buildPageItems(current: number, last: number): (number | null)[] {
    const wanted = new Set([1, last, current - 2, current - 1, current, current + 1, current + 2].filter((n) => n >= 1 && n <= last));
    const items: (number | null)[] = [];
    let prev = 0;
    for (const n of [...wanted].sort((a, b) => a - b)) {
      if (n - prev > 1) items.push(null); // 건너뛴 구간은 … 로 표시
      items.push(n);
      prev = n;
    }
    return items;
  }

  // ---------- 체인 / 스크립트 펼침 ----------
  function toggleChain(id: string) {
    const next = new Set(openChains);
    next.has(id) ? next.delete(id) : next.add(id);
    openChains = next;
  }

  function relatedKey(chain: string, job: string) {
    return `${chain}|${job}`;
  }

  async function loadRelated(chain: string, job: string) {
    const key = relatedKey(chain, job);
    if (related[key]?.status === "ok" || related[key]?.status === "loading") return;
    related = { ...related, [key]: { status: "loading" } };
    try {
      const params = new URLSearchParams({ chainId: chain, jobId: job });
      const data = await getJson<RelatedInfo>(`${$rooturl}/batchchain/related?${params}`);
      related = { ...related, [key]: { status: "ok", data } };
    } catch (error) {
      const message = error instanceof Error ? error.message : "연관정보 조회에 실패했습니다.";
      related = { ...related, [key]: { status: "error", message } };
    }
  }

  // 스크립트를 누르면 그 행 바로 아래에 연관정보를 펼침 (여러 개 동시 가능, 다시 누르면 접힘)
  function toggleStep(chain: string, job: string) {
    const set = new Set(picked[chain] ?? []);
    if (set.has(job)) {
      set.delete(job);
    } else {
      set.add(job);
      loadRelated(chain, job);
    }
    picked = { ...picked, [chain]: set };
  }

  function showAll(row: ChainRow) {
    picked = { ...picked, [row.chainId]: new Set(row.steps.map((s) => s.jobId)) };
    row.steps.forEach((s) => loadRelated(row.chainId, s.jobId));
  }

  function hideAll(chain: string) {
    picked = { ...picked, [chain]: new Set() };
  }

  function toggleSection(key: string) {
    const next = new Set(closedSections);
    next.has(key) ? next.delete(key) : next.add(key);
    closedSections = next;
  }

  // 실행 흐름: 사용여부 조건이 걸려 있으면 그 조건에 맞는 스텝만 (전체 스텝 목록은 열었을 때 보여 줌)
  function flowSteps(row: ChainRow): Step[] {
    return appliedUseYn ? row.steps.filter((s) => s.useYn === appliedUseYn) : row.steps;
  }

  // 'YYYY-MM-DD HH:MM:SS.mmm' → 'YYYY-MM-DD HH:MM'
  function fmt(dt: string | null | undefined) {
    return dt ? dt.slice(0, 16) : "-";
  }

  load();
</script>

<!--
  배치 체인 실행순서 조회
  - 화면 높이 고정: 제목/조회조건은 작게, 표 영역이 남는 높이를 모두 차지하고 그 안에서만 스크롤
  - 상단 메뉴(nav) 높이가 h-16(4rem)+테두리라서 4.25rem 을 뺌. 메뉴 높이가 바뀌면 이 값만 조정
-->
{#if busy}
  <!-- 로딩창: 서버 요청 중에는 화면 전체를 덮어 중복 클릭을 막음 -->
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="status" aria-live="polite">
    <div class="flex items-center gap-3 rounded-lg border border-gray-600 bg-gray-800 px-6 py-4 text-sm text-gray-100 shadow-xl">
      <span class="h-5 w-5 animate-spin rounded-full border-2 border-gray-500 border-t-sky-400"></span>
      조회 중입니다...
    </div>
  </div>
{/if}

<section class="mx-auto flex h-[calc(100dvh-4.25rem)] w-[96%] flex-col gap-2 py-2 text-gray-100">
  <!-- 제목 + 건수 -->
  <header class="flex flex-none items-center justify-between gap-3">
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 class="whitespace-nowrap text-lg font-semibold">배치 체인 실행순서 조회</h1>
      <span class="text-sm text-gray-300">
        {#if result}조회 결과: 체인 {result.total}건 / 스텝 {result.totalSteps}건{/if}
      </span>
      <span
        class="cursor-help text-xs text-sky-300"
        title="체인 행을 누르면 열립니다. 스크립트(.sh)를 누르면 그 아래에 연관 파일·테이블 정보가 펼쳐지고, 여러 개를 동시에 펼칠 수 있습니다. 표 머리글(체인ID / 스텝 수 / 수정일자)을 누르면 정렬되고, 같은 머리글을 다시 누르면 방향이 바뀝니다."
      >ⓘ 사용법</span>
    </div>
  </header>

  <!-- 조회 조건 (한 줄) -->
  <div class="flex flex-none flex-wrap items-end gap-x-3 gap-y-2 rounded-lg border border-gray-600 bg-gray-800 px-3 py-2">
    <label class="flex flex-col gap-0.5 text-xs text-gray-300">체인ID
      <input
        class="h-8 w-48 rounded-md border border-gray-500 bg-gray-700 px-2 text-sm text-gray-100"
        placeholder="예) CHAIN-214"
        bind:value={chainId}
        on:keydown={(event) => event.key === "Enter" && search()}
      />
    </label>
    <label class="flex flex-col gap-0.5 text-xs text-gray-300">스크립트명
      <input
        class="h-8 w-48 rounded-md border border-gray-500 bg-gray-700 px-2 text-sm text-gray-100"
        placeholder="예) mmaim054.sh"
        bind:value={jobId}
        on:keydown={(event) => event.key === "Enter" && search()}
      />
    </label>
    <label class="flex flex-col gap-0.5 text-xs text-gray-300">사용여부
      <select class="h-8 w-32 rounded-md border border-gray-500 bg-gray-700 px-2 text-sm text-gray-100" bind:value={useYn} on:change={search}>
        <option value="Y">사용(Y)</option>
        <option value="N">미사용(N)</option>
        <option value="">전체</option>
      </select>
    </label>
    <label class="flex flex-col gap-0.5 text-xs text-gray-300">페이지당
      <select class="h-8 w-28 rounded-md border border-gray-500 bg-gray-700 px-2 text-sm text-gray-100" bind:value={size} on:change={search}>
        {#each PAGE_SIZES as option}
          <option value={option}>{option}건</option>
        {/each}
      </select>
    </label>
    <button class="btn-primary ml-auto h-8 !py-0 text-sm" on:click={search} disabled={loading}>{loading ? "조회 중..." : "조회"}</button>
  </div>

  {#if errorMessage}
    <p class="flex-none rounded border border-red-500 bg-red-950/40 px-3 py-2 text-sm text-red-200" role="alert">{errorMessage}</p>
  {/if}

  <!-- 데이터 영역: 남는 높이를 모두 차지, 높이 고정 + 내부 스크롤, 머리글 고정 -->
  <div class="min-h-0 flex-1 overflow-auto rounded-lg border border-gray-600 bg-gray-900">
    <table class="w-full table-fixed border-separate border-spacing-0 text-left text-sm">
      <colgroup>
        <col style="width: 2.5rem" /><col style="width: 11rem" /><col /><col style="width: 6.5rem" /><col style="width: 10.5rem" />
      </colgroup>
      <thead>
        <tr class="text-gray-100">
          <th class="sticky top-0 z-10 border-b border-gray-600 bg-gray-700 p-3"></th>
          <th class="sticky top-0 z-10 cursor-pointer select-none whitespace-nowrap border-b border-gray-600 bg-gray-700 p-3 hover:bg-gray-600" on:click={() => sortBy("chain")}>
            체인ID <span class="text-xs text-sky-300">{sortMarks.chain}</span>
          </th>
          <th class="sticky top-0 z-10 border-b border-gray-600 bg-gray-700 p-3">실행 흐름</th>
          <th class="sticky top-0 z-10 cursor-pointer select-none whitespace-nowrap border-b border-gray-600 bg-gray-700 p-3 text-right hover:bg-gray-600" on:click={() => sortBy("cnt")}>
            스텝 수 <span class="text-xs text-sky-300">{sortMarks.cnt}</span>
          </th>
          <th class="sticky top-0 z-10 cursor-pointer select-none whitespace-nowrap border-b border-gray-600 bg-gray-700 p-3 hover:bg-gray-600" on:click={() => sortBy("upd")}>
            수정일자 <span class="text-xs text-sky-300">{sortMarks.upd}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {#if !result}
          <tr><td class="p-8 text-center text-gray-300" colspan="5">{loading ? "조회 중입니다." : "조회 결과가 없습니다."}</td></tr>
        {:else if !result.rows.length}
          <tr><td class="p-8 text-center text-gray-300" colspan="5">{loading ? "조회 중입니다." : "조회된 체인이 없습니다."}</td></tr>
        {:else}
          {#each result.rows as row (row.chainId)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
            <tr class="cursor-pointer hover:bg-gray-700/60" on:click={() => toggleChain(row.chainId)}>
              <td class="border-t border-gray-700 p-3 text-gray-400">
                <button
                  type="button"
                  class="w-5 text-center"
                  aria-expanded={openChains.has(row.chainId)}
                  aria-label="{row.chainId} {openChains.has(row.chainId) ? '접기' : '펼치기'}"
                  on:click|stopPropagation={() => toggleChain(row.chainId)}
                >{openChains.has(row.chainId) ? "▼" : "▶"}</button>
              </td>
              <td class="break-all border-t border-gray-700 p-3 font-medium">{row.chainId}</td>
              <td class="border-t border-gray-700 p-3">
                <!-- 실행 흐름은 줄이지 않고 전부 표시 (길면 줄바꿈) -->
                <div class="flex flex-wrap items-center gap-x-1 gap-y-1.5">
                  {#each flowSteps(row) as step, index (step.stepSeq)}
                    {#if index > 0}<span class="text-gray-400">→</span>{/if}
                    <span class="break-all rounded px-2 py-0.5 {appliedJobId && step.jobId.toLowerCase().includes(appliedJobId.toLowerCase()) ? 'bg-yellow-600/40 text-yellow-100' : 'bg-gray-700'}">{step.jobId}</span>
                  {/each}
                </div>
              </td>
              <td class="whitespace-nowrap border-t border-gray-700 p-3 text-right">{row.stepCnt}</td>
              <td class="whitespace-nowrap border-t border-gray-700 p-3 text-gray-300">{fmt(row.updDt)}</td>
            </tr>

            {#if openChains.has(row.chainId)}
              <tr class="bg-gray-800/70">
                <td></td>
                <td colspan="4" class="p-3">
                  <div class="mb-2 flex items-center justify-between gap-2 text-sm font-semibold">
                    <span>스크립트 ({row.steps.length}) <span class="text-xs font-normal text-gray-400">· 누르면 바로 아래에 연관 정보가 펼쳐집니다</span></span>
                    <span class="flex gap-1 text-xs font-normal">
                      <button class="rounded border border-gray-500 bg-gray-700 px-2 py-0.5 hover:border-sky-400" on:click={() => showAll(row)}>전체 보기</button>
                      <button class="rounded border border-gray-500 bg-gray-700 px-2 py-0.5 hover:border-sky-400" on:click={() => hideAll(row.chainId)}>전체 닫기</button>
                    </span>
                  </div>

                  <div class="flex flex-col gap-1 rounded border border-gray-700 bg-gray-900 p-1">
                    {#each row.steps as step (step.stepSeq)}
                      {@const on = picked[row.chainId]?.has(step.jobId) ?? false}
                      {@const info = related[relatedKey(row.chainId, step.jobId)]}
                      <div class="flex flex-col gap-1">
                        <button
                          type="button"
                          class="flex w-full items-start gap-2 rounded border px-2 py-1 text-left text-xs {on ? 'border-sky-300 bg-blue-700' : 'border-gray-600 bg-gray-700 hover:border-sky-400'} {step.useYn === 'N' ? 'opacity-60' : ''}"
                          aria-expanded={on}
                          on:click={() => toggleStep(row.chainId, step.jobId)}
                        >
                          <b class="w-8 flex-none font-medium {on ? 'text-blue-100' : 'text-gray-400'}">{step.stepSeq}</b>
                          <span class="min-w-0 flex-1 break-all {step.useYn === 'N' ? 'line-through' : ''}">{step.jobId}{step.useYn === "N" ? " (미사용)" : ""}</span>
                          <em class="flex-none not-italic {on ? 'text-blue-100' : 'text-gray-400'}">{fmt(step.updDt)}</em>
                          <i class="ml-1 flex-none not-italic text-gray-300">{on ? "▼" : "▶"}</i>
                        </button>

                        {#if on}
                          <div class="mb-1 ml-6 rounded-lg border border-blue-500 bg-gray-800 p-3">
                            <div class="mb-2 break-all text-sm font-semibold">
                              ▸ {step.jobId} 연관 정보
                              <span class="text-xs font-normal text-gray-400">(스크립트를 다시 누르면 닫힘)</span>
                              {#if info?.status === "ok" && info.data?.scripts?.length}
                                {@const scripts = info.data.scripts}
                                {#each scripts as script (script.logId)}
                                  <button
                                    type="button"
                                    class="ml-2 rounded border border-sky-500 px-1.5 py-0.5 text-xs font-normal text-sky-300 hover:bg-sky-900"
                                    title="{script.name} 소스 보기{scripts.length > 1 ? ` (${script.bizSeCd} / ${script.servers})` : ''}"
                                    on:click={() => openFileContent({ type: "SH", name: script.name, logId: script.logId })}
                                  >소스 보기{scripts.length > 1 ? ` (${script.bizSeCd} / ${script.servers})` : ""}</button>
                                {/each}
                              {/if}
                              {#if info?.status === "ok" && info.data?.source === "hardcoded"}
                                <span class="ml-1 rounded bg-yellow-700/60 px-1.5 py-0.5 text-xs font-normal text-yellow-100" title="DB 조회가 아니라 서버에 하드코딩된 임시 값입니다. servers/model/tbatchChainRelated.js 를 교체하면 실제 값으로 바뀝니다.">임시 값</span>
                              {/if}
                            </div>

                            {#if !info || info.status === "loading"}
                              <p class="text-xs text-gray-300">연관정보를 불러오는 중입니다...</p>
                            {:else if info.status === "error"}
                              <p class="text-xs text-red-300" role="alert">{info.message}</p>
                            {:else if info.data && info.data.source === "db" && !info.data.collected}
                              <p class="text-xs text-gray-400">수집된 소스가 없습니다. (rsync_terastream_logs 에 {step.jobId} 가 없음)</p>
                            {:else if info.data}
                              {@const files = info.data.files}
                              {@const fileKey = `${row.chainId}|${step.jobId}|files`}
                              <div>
                                <div class="min-w-0 rounded border border-gray-700 p-2">
                                  <button class="w-full text-left text-sm font-semibold" on:click={() => toggleSection(fileKey)}>
                                    {closedSections.has(fileKey) ? "▶" : "▼"} 연관 파일 <span class="text-gray-400">({files.length})</span>
                                  </button>
                                  {#if !closedSections.has(fileKey)}
                                    <ul class="mt-2 space-y-1">
                                      {#each files as file}
                                        <li class="flex items-start gap-2 text-xs">
                                          <span class="min-w-10 flex-none rounded px-1.5 text-center font-semibold {FILE_TYPE_CLASS[file.type] ?? 'bg-gray-600'}">{FILE_TYPE_LABEL[file.type] ?? file.type}</span>
                                          <span class="break-all">
                                            {#if file.logId}
                                              <button
                                                type="button"
                                                class="break-all text-left text-sky-300 underline decoration-dotted hover:text-sky-200"
                                                title="눌러서 소스 내용 보기"
                                                on:click={() => openFileContent(file)}
                                              >{file.name}</button>
                                            {:else}
                                              {file.name}
                                            {/if}
                                            {#if file.path}<span class="ml-2 text-emerald-300" title="env_code 로 바꾼 실제 경로">→ {file.path}</span>{/if}
                                            {#if file.resolved === false}<span class="ml-1 text-yellow-300" title="호출 대상 파일이 rsync_terastream_logs 에 수집되어 있지 않습니다.">(파일 미수집)</span>{/if}
                                            {#if file.via}<span class="ml-1 text-gray-400">← {file.via}</span>{/if}
                                          </span>
                                        </li>
                                      {:else}
                                        <li class="text-xs text-gray-400">연관 파일이 없습니다.</li>
                                      {/each}
                                    </ul>
                                  {/if}
                                </div>
                              </div>
                            {/if}
                          </div>
                        {/if}
                      </div>
                    {/each}
                  </div>
                </td>
              </tr>
            {/if}
          {/each}
        {/if}
      </tbody>
    </table>
  </div>

  <!-- 페이징 (하단 고정) -->
  <div class="flex flex-none flex-wrap items-center justify-between gap-3 px-1 text-sm text-gray-300">
    <span>{firstNo}–{lastNo} / 총 {total}건</span>
    <span class="flex flex-wrap items-center gap-1">
      <button class="min-w-8 rounded border border-gray-600 bg-gray-700 px-2 py-1 disabled:opacity-40" disabled={page === 1} on:click={() => goPage(1)} aria-label="처음">«</button>
      <button class="min-w-8 rounded border border-gray-600 bg-gray-700 px-2 py-1 disabled:opacity-40" disabled={page === 1} on:click={() => goPage(page - 1)} aria-label="이전">‹</button>
      {#each pageItems as item}
        {#if item === null}
          <span class="px-1 text-gray-400">…</span>
        {:else}
          <button
            class="min-w-8 rounded border px-2 py-1 {item === page ? 'border-sky-300 bg-blue-700 font-semibold text-white' : 'border-gray-600 bg-gray-700 hover:border-sky-400'}"
            aria-current={item === page ? "page" : undefined}
            on:click={() => goPage(item)}
          >{item}</button>
        {/if}
      {/each}
      <button class="min-w-8 rounded border border-gray-600 bg-gray-700 px-2 py-1 disabled:opacity-40" disabled={page === totalPages} on:click={() => goPage(page + 1)} aria-label="다음">›</button>
      <button class="min-w-8 rounded border border-gray-600 bg-gray-700 px-2 py-1 disabled:opacity-40" disabled={page === totalPages} on:click={() => goPage(totalPages)} aria-label="마지막">»</button>
    </span>
    <span>{page} / {totalPages} 페이지</span>
  </div>

  <SourceFileContentModal
    bind:open={showFileContent}
    logId={contentLogId}
    fileName={contentFileName}
    fileExt={contentFileExt}
  />
</section>
