<script lang="ts" generics="Row extends BaseRow, Step extends BaseStep">
  // =============================================================
  // BatchChainLayout.svelte — 배치체인 / 배치체인 파일흐름 화면의 공통 틀
  //   제목 → 조회조건(BatchChainFilters) → 오류 → 체인 목록 → 페이지 이동(BatchChainPager)
  //   사용처: BatchChainList.svelte, BatchChainFlow.svelte
  //   두 화면이 서로 다른 것은 아래 "화면별 설정"으로 받습니다.
  //   디자인: batchChain.css / 공통 설정과 계산: batchChain.ts
  // =============================================================
  import type { Snippet } from "svelte";
  import { rooturl } from "../../aqtstore";
  import BatchChainFilters from "./BatchChainFilters.svelte";
  import BatchChainPager from "./BatchChainPager.svelte";
  import BatchChainRelatedPanel from "./BatchChainRelatedPanel.svelte";
  import { COPIED_TIME, DEFAULT_PAGE_SIZE, isMatch, STEP_LIMIT, toggleInSet } from "./batchChain";
  import type { BaseRow, BaseStep, Conditions, Option, PageResult } from "./batchChain";
  import "./batchChain.css";

  // ---------- 화면별 설정 ----------
  export let title: string;
  export let guide: string; // 제목 아래 안내 문구
  export let endpoint: string; // 조회 API 주소 (예: /batchchain)
  export let failMessage: string; // 원인을 알 수 없는 조회 오류일 때의 문구
  export let sortOptions: Option[] = []; // 비우면 정렬 선택을 숨김
  export let defaultSort = ""; // 처음 열었을 때의 정렬 (sortOptions 의 value 중 하나)
  export let searchLabel = "체인ID 또는 스크립트명 검색"; // 검색칸 안내 문구
  /** 검색어와 비교할 스텝의 이름들. 맞는 스텝은 노란 테두리로 표시 */
  export let searchNames: (step: Step) => string[] = (step) => [step.jobId];
  export let numberedPager = false; // true: 1 2 3 … 9 번호 버튼 / false: "1 / 9"
  /** 서버가 준 체인 1줄 → 화면에 그릴 스텝 (useYn: 조회에 쓴 사용여부, "" = 전체) */
  export let toSteps: (row: Row, useYn: string) => Step[];
  /** '복사' 버튼이 복사할 텍스트 */
  export let toCopyText: (row: Row, steps: Step[]) => string;
  /** 체인ID 아래 작은 글씨 */
  export let meta: Snippet<[row: Row, steps: Step[]]>;
  /** 스텝 1개 (matched: 검색어와 맞는 스크립트인지) */
  export let stepItem: Snippet<[step: Step, index: number, matched: boolean]>;
  /** 스텝 사이를 잇는 선. 없으면 stepItem 이 화살표를 직접 그림 */
  export let flowLines: Snippet | undefined = undefined;

  // ---------- 조회 ----------
  let conditions: Conditions = { keyword: "", bizCd: "", useYn: "Y", sortValue: defaultSort, size: DEFAULT_PAGE_SIZE };
  let page = 1;
  let result: PageResult<Row> | null = null;
  let applied = { keyword: "", useYn: "Y" }; // 마지막으로 조회한 조건. 입력 중인 값과 나눠야 화면이 흔들리지 않음
  let loading = false;
  let errorMessage = "";
  let lastRequestNo = 0; // 늦게 도착한 이전 응답이 최신 화면을 덮어쓰지 않게 하는 번호
  let listElement: HTMLDivElement;

  function buildQuery(): URLSearchParams {
    const { keyword, bizCd, useYn, sortValue, size } = conditions;
    const query = new URLSearchParams({ useYn, page: String(page), size: String(size) });
    if (sortValue) {
      const [sort, dir] = sortValue.split(":");
      query.set("sort", sort);
      query.set("dir", dir);
    }
    if (bizCd) query.set("bizCd", bizCd);
    if (keyword.trim()) query.set("keyword", keyword.trim());
    return query;
  }

  async function fetchPage(): Promise<PageResult<Row>> {
    const response = await fetch(`${$rooturl}${endpoint}?${buildQuery()}`);
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? "요청에 실패했습니다.");
    return body;
  }

  async function load() {
    const requestNo = ++lastRequestNo;
    const requested = { keyword: conditions.keyword.trim(), useYn: conditions.useYn };
    loading = true;
    errorMessage = "";
    try {
      const newResult = await fetchPage();
      if (requestNo !== lastRequestNo) return;
      result = newResult;
      applied = requested;
      await backToLastPage(newResult.total);
    } catch (error) {
      if (requestNo !== lastRequestNo) return;
      errorMessage = error instanceof Error ? error.message : failMessage;
    } finally {
      if (requestNo === lastRequestNo) loading = false;
    }
  }

  // 그사이 건수가 줄어 없는 페이지가 됐으면 마지막 페이지를 다시 조회
  async function backToLastPage(total: number) {
    const lastPage = Math.max(1, Math.ceil(total / conditions.size));
    if (page <= lastPage) return;
    page = lastPage;
    await load();
  }

  // 조건이 바뀌면 1페이지부터
  function search() {
    page = 1;
    load();
  }

  function movePage(nextPage: number) {
    page = nextPage;
    listElement?.scrollTo({ top: 0 });
    load();
  }

  // ---------- 체인 1줄의 버튼 ----------
  let openedIds = new Set<string>(); // '자세히'를 펼친 체인
  let expandedIds = new Set<string>(); // '더 보기'로 스텝을 모두 펼친 체인
  let copiedId = ""; // 방금 복사한 체인

  function clearCopied(chainId: string) {
    if (copiedId === chainId) copiedId = ""; // 그사이 다른 체인을 복사했으면 그대로 둠
  }

  async function copyRow(row: Row, steps: Step[]) {
    try {
      await navigator.clipboard.writeText(toCopyText(row, steps));
      copiedId = row.chainId;
      setTimeout(() => clearCopied(row.chainId), COPIED_TIME);
    } catch {
      errorMessage = "클립보드에 복사하지 못했습니다. (브라우저 권한 확인)";
    }
  }

  load();
</script>

<section class="bc-page">
  <header>
    <h1 class="bc-title">{title}</h1>
    <p class="bc-sum">
      {#if result}체인 <b>{result.total}개</b> · 스텝 <b>{result.totalSteps}개</b>{" · "}{/if}{guide}
    </p>
  </header>

  <BatchChainFilters bind:conditions {sortOptions} {searchLabel} onSearch={search} />

  {#if errorMessage}
    <div class="bc-error" role="alert"><span>{errorMessage}</span><button type="button" on:click={load}>다시 조회</button></div>
  {/if}

  <!-- 체인 목록 -->
  <div class="bc-list" class:is-loading={loading && result} bind:this={listElement}>
    {#if result?.rows.length}
      {#each result.rows as row (row.chainId)}
        {@const steps = toSteps(row, applied.useYn)}
        {@const bizCd = steps.find((step) => step.bizCd)?.bizCd ?? ""}
        {@const opened = openedIds.has(row.chainId)}
        <!-- 접힌 쪽에 검색어와 맞는 스크립트가 있으면 놓치지 않도록 처음부터 펼침 -->
        {@const hiddenMatch = steps.slice(STEP_LIMIT).some((step) => isMatch(searchNames(step), applied.keyword))}
        {@const expanded = hiddenMatch || expandedIds.has(row.chainId)}
        <article class="bc-item" class:is-open={opened}>
          <div class="bc-row">
            <span class="bc-avatar" class:has-biz={bizCd} title={bizCd ? `업무코드 ${bizCd}` : "수집된 소스 없음"}>{bizCd || "–"}</span>
            <div>
              <span class="bc-name">{row.chainId}</span>
              <span class="bc-meta">{@render meta(row, steps)}</span>
              <div class="bc-actions">
                <button type="button" on:click={() => copyRow(row, steps)}>{copiedId === row.chainId ? "복사됨 ✓" : "복사"}</button>
                <button
                  type="button"
                  class="bc-detail"
                  aria-expanded={opened}
                  on:click={() => (openedIds = toggleInSet(openedIds, row.chainId))}
                >{opened ? "자세히 ▲" : "자세히 ▼"}</button>
              </div>
            </div>
            <div class="bc-flow" class:has-lines={flowLines}>
              {#each expanded ? steps : steps.slice(0, STEP_LIMIT) as step, index (step.stepSeq)}
                {@render stepItem(step, index, isMatch(searchNames(step), applied.keyword))}
              {:else}
                <span class="bc-meta">표시할 스텝이 없습니다.</span>
              {/each}
              {#if steps.length > STEP_LIMIT && !hiddenMatch}
                <button type="button" class="bc-more" on:click={() => (expandedIds = toggleInSet(expandedIds, row.chainId))}>{expanded ? "접기" : `+${steps.length - STEP_LIMIT}개 더 보기`}</button>
              {/if}
              {@render flowLines?.()}
            </div>
          </div>
          {#if opened}
            <div class="bc-panel"><BatchChainRelatedPanel chainId={row.chainId} steps={row.steps} /></div>
          {/if}
        </article>
      {/each}
    {:else if loading}
      <p class="bc-empty">조회 중입니다.</p>
    {:else}
      <p class="bc-empty">{result ? "조건에 맞는 체인이 없습니다." : ""}</p>
    {/if}
  </div>

  <BatchChainPager {page} size={conditions.size} total={result?.total ?? 0} rowCount={result?.rows.length ?? 0} numbered={numberedPager} onMove={movePage} />
</section>
