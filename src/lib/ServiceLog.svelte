<script lang="ts">
  // =============================================================
  // ServiceLog.svelte — 서비스 로그 (관리자 메뉴)
  //   위: 조회조건(기간 · 사용자 · 검색어 · 결과)  가운데: 요청 목록  아래: 페이지 번호  행을 누르면: 자세한 내용 팝업
  //   기록은 서버(servers/middle/requestLog.js)가 모든 요청마다 자동으로 남깁니다. 이 화면은 보기만 합니다.
  //   계산·타입: ./components/serviceLog.ts
  // =============================================================
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import BatchChainPager from "./components/BatchChainPager.svelte";
  import { RESULT_CLASS, RESULT_FILTERS, RESULT_TEXT, isSlow, secondsText, today } from "./components/serviceLog";
  import type { LogAnswer, LogRow } from "./components/serviceLog";
  import "./components/batchChain.css";
  import "./components/execScript.css";

  let conditions = { from: today(), to: today(), user: "", keyword: "", result: "" };
  let shown = { ...conditions }; // 지금 목록의 조건. 입력칸만 바꾸고 페이지를 넘겨도 같은 조건으로 봄
  let answer: LogAnswer = { rows: [], page: 1, size: 50, total: 0, isCut: false, until: "", slowMs: 500 };
  let listElement: HTMLElement;
  let loading = false;
  let errorMessage = "";
  let detail: LogRow | null = null;

  $: emptyText = loading ? "조회 중입니다." : errorMessage ? "목록을 불러오지 못했습니다." : "조건에 맞는 로그가 없습니다.";
  $: details = detail ? detailLines(detail) : [];

  /** 팝업에 보여줄 [이름, 내용] 목록 */
  function detailLines(row: LogRow): [string, string][] {
    return [
      ["시각", row.at],
      ["사용자", row.user || "알 수 없음"],
      ["접속 IP", row.ip],
      ["화면", row.screen || "알 수 없음"],
      ["서비스", row.service],
      ["주소", `${row.method} ${row.path}`],
      ["요청 값", row.params || "없음"],
      ["걸린 시간", secondsText(row.ms)],
      ["상태 코드", row.status === null ? "답을 보내지 못함" : String(row.status)],
      ["실패 이유", row.reason || "없음"],
    ];
  }

  /** 조회 버튼: 새로 쌓인 로그까지 1페이지부터 */
  function loadLogs() {
    shown = { ...conditions };
    return loadPage(1, "");
  }

  async function loadPage(page: number, until: string) {
    loading = true;
    errorMessage = "";
    try {
      const response = await fetch(`${$rooturl}/servicelog?${new URLSearchParams({ ...shown, page: String(page), until })}`);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message ?? "서버에서 응답을 받지 못했습니다.");
      answer = body;
      listElement?.scrollTo({ top: 0 });
    } catch (error) {
      answer = { ...answer, rows: [], page: 1, total: 0, isCut: false, until: "" };
      errorMessage = error instanceof TypeError ? "서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인해 주세요." : (error as Error).message;
    } finally {
      loading = false;
    }
  }

  function closeDetail() {
    detail = null;
  }

  onMount(loadLogs);
</script>

<svelte:window on:keydown={(event) => event.key === "Escape" && closeDetail()} />

<section class="bc-page ex-page">
  <header class="ex-head">
    <h1 class="bc-title">서비스 로그</h1>
    <span class="ex-note">모든 화면의 서버 요청이 자동으로 기록됩니다. 행을 누르면 자세한 내용이 나옵니다.</span>
  </header>

  <form class="q-bar" on:submit|preventDefault={loadLogs}>
    <label class="q-pill">시작일 <input type="date" required bind:value={conditions.from} /></label>
    <label class="q-pill">종료일 <input type="date" required bind:value={conditions.to} /></label>
    <input class="q-search is-short" placeholder="사용자" aria-label="사용자" bind:value={conditions.user} />
    <input class="q-search" placeholder="화면, 서비스, 요청 값, 실패 이유" aria-label="검색어" bind:value={conditions.keyword} />
    <select class="q-select" aria-label="결과" bind:value={conditions.result} on:change={loadLogs}>
      {#each RESULT_FILTERS as filter}<option value={filter.value}>{filter.name}</option>{/each}
    </select>
    <button class="q-submit" disabled={loading}>{loading ? "조회 중..." : "조회"}</button>
  </form>

  {#if errorMessage}<p class="ex-alert is-error" role="alert">{errorMessage}</p>{/if}

  <div class="ex-panel ex-history">
    <div class="ex-panel-head">
      <h2>요청 목록 <span class="ex-count">{answer.total}건{answer.isCut ? " 이상" : ""}</span></h2>
      {#if answer.isCut}<span class="ex-warn">로그가 많아 최근 것부터 일부만 찾았습니다. 기간이나 조건을 좁혀 주세요.</span>{/if}
    </div>
    <div class="ex-panel-body" bind:this={listElement}>
      <table class="ex-table">
        <colgroup><col style="width:12.5rem" /><col style="width:7rem" /><col style="width:11rem" /><col style="width:9rem" /><col /><col style="width:6.5rem" /><col style="width:7rem" /></colgroup>
        <thead><tr><th>시각</th><th>사용자</th><th>화면</th><th>서비스</th><th>주소와 요청 값</th><th>걸린 시간</th><th>결과</th></tr></thead>
        <tbody>
          {#each answer.rows as row}
            <tr class="is-link" on:click={() => (detail = row)}>
              <td class="whitespace-nowrap"><button class="ex-link" aria-label="{row.at} 요청 자세히 보기" on:click|stopPropagation={() => (detail = row)}>{row.at.slice(0, 19)}</button></td>
              <td>{row.user || "-"}</td>
              <td class="is-strong">{row.screen || "-"}</td>
              <td>{row.service}</td>
              <td class="is-mono"><span class="ex-one-line" title="{row.method} {row.path} {row.params}">{row.method} {row.path} {row.params}</span></td>
              <td class="whitespace-nowrap">{#if isSlow(row, answer.slowMs)}<span class="ex-warn">{secondsText(row.ms)}</span>{:else}{secondsText(row.ms)}{/if}</td>
              <td><span class="ex-status {RESULT_CLASS[row.result]}">{RESULT_TEXT[row.result]}</span></td>
            </tr>
          {:else}
            <tr><td colspan="7" class="ex-none">{emptyText}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>

  <BatchChainPager
    page={answer.page}
    size={answer.size}
    total={answer.total}
    rowCount={answer.rows.length}
    numbered
    hasMore={answer.isCut}
    onMove={(page) => !loading && loadPage(page, answer.until)}
  />

  {#if detail}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pop-overlay" on:click|self={closeDetail}>
      <div class="pop is-wide" role="dialog" aria-modal="true" aria-labelledby="log-title">
        <header>
          <h2 id="log-title">요청 내용 <span class="ex-status {RESULT_CLASS[detail.result]}">{RESULT_TEXT[detail.result]}</span></h2>
          <button class="pop-close" on:click={closeDetail} aria-label="닫기">×</button>
        </header>
        <div class="pop-body">
          <table class="ex-table">
            <colgroup><col style="width:8rem" /><col /></colgroup>
            <tbody>{#each details as [name, text]}<tr><td class="is-dim">{name}</td><td class="is-strong">{text}</td></tr>{/each}</tbody>
          </table>
        </div>
        <footer><button class="pop-btn" on:click={closeDetail}>닫기</button></footer>
      </div>
    </div>
  {/if}
</section>
