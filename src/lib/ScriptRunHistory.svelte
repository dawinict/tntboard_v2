<script lang="ts">
  // =============================================================
  // ScriptRunHistory.svelte — 스크립트 실행 이력 (관리자 메뉴)
  //   위: 조회조건(스크립트 · 상태)  가운데: 실행 목록  행을 누르면: 실행 결과(출력) 팝업
  //   기록은 '스크립트 실행' 화면에서 실행할 때 서버(execRunner.js)가 자동으로 남깁니다. 이 화면은 보기만 합니다.
  //   계산·타입: ./components/runHistory.ts
  // =============================================================
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import { MAX_ROWS, STATUS_CLASS, STATUS_TEXT, blockName, elapsedText, hideSecrets, screenText } from "./components/runHistory";
  import type { RunDetail, RunRow, Script, Status } from "./components/runHistory";
  import "./components/batchChain.css";
  import "./components/execScript.css";

  let scripts: Script[] = [];
  let rows: RunRow[] = [];
  let paramTypes: Record<number, string[]> = {}; // 스크립트 ID → 파라메터유형 목록 (비밀번호 가리기용)
  let scriptId: number | "" = "";
  let status: Status | "" = "";
  let loading = false;
  let errorMessage = "";
  let detail: RunDetail | null = null;

  $: emptyText = getEmptyText(loading, errorMessage, status);
  $: visibleRows = rows.filter((row) => !status || row.status === status);
  $: commandOf = (row: RunRow) => hideSecrets(row.command, paramTypes[row.script_id] ?? []);

  /** 목록이 비었을 때 보여줄 안내 */
  function getEmptyText(isLoading: boolean, error: string, chosenStatus: string) {
    if (isLoading) return "조회 중입니다.";
    if (error) return "목록을 불러오지 못했습니다.";
    if (chosenStatus) return "이 상태의 실행 이력이 없습니다.";
    return "실행 이력이 없습니다. '스크립트 실행' 화면에서 실행하면 여기에 쌓입니다.";
  }

  async function request<T>(url: string): Promise<T> {
    const response = await fetch(`${$rooturl}/execscript${url}`);
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? "서버에서 응답을 받지 못했습니다. 서버가 켜져 있는지 확인해 주세요.");
    return body as T;
  }

  function showError(error: unknown) {
    errorMessage = error instanceof TypeError ? "서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인해 주세요." : (error as Error).message;
  }

  async function loadParamTypes(runs: RunRow[]) {
    const scriptIds = [...new Set(runs.map((run) => run.script_id))];
    const lists = await Promise.all(scriptIds.map((id) => request<{ type: string }[]>(`/scripts/${id}/params`)));
    paramTypes = Object.fromEntries(scriptIds.map((id, i) => [id, lists[i].map((param) => param.type)]));
  }

  async function loadRuns() {
    loading = true;
    errorMessage = "";
    try {
      const runs = await request<RunRow[]>(`/runs${scriptId ? `?scriptId=${scriptId}` : ""}`);
      await loadParamTypes(runs); // 가릴 값을 먼저 알아낸 뒤에 목록을 보여줍니다.
      rows = runs;
    } catch (error) {
      rows = [];
      showError(error);
    } finally {
      loading = false;
    }
  }

  async function openDetail(row: RunRow) {
    errorMessage = "";
    try {
      detail = await request<RunDetail>(`/runs/${row.run_id}`);
    } catch (error) {
      showError(error);
    }
  }

  function closeDetail() {
    detail = null;
  }

  onMount(async () => {
    await loadRuns();
    scripts = await request<Script[]>("/scripts").catch((error) => (showError(error), []));
  });
</script>

<svelte:window on:keydown={(event) => event.key === "Escape" && closeDetail()} />

<section class="bc-page ex-page">
  <header class="ex-head">
    <h1 class="bc-title">스크립트 실행 이력</h1>
    <span class="ex-note">최근 {MAX_ROWS}건까지 보여줍니다. 행을 누르면 실행 결과가 나옵니다.</span>
  </header>

  <div class="q-bar">
    <select class="q-select" aria-label="스크립트" bind:value={scriptId} on:change={loadRuns}>
      <option value="">스크립트 전체</option>
      {#each scripts as script (script.id)}<option value={script.id}>{script.shell_nm}</option>{/each}
    </select>
    <select class="q-select" aria-label="상태" bind:value={status}>
      <option value="">상태 전체</option>
      {#each Object.entries(STATUS_TEXT) as [code, name]}<option value={code}>{name}</option>{/each}
    </select>
    <button class="q-submit" on:click={loadRuns} disabled={loading}>{loading ? "조회 중..." : "조회"}</button>
  </div>

  {#if errorMessage}<p class="ex-alert is-error" role="alert">{errorMessage}</p>{/if}

  <div class="ex-panel ex-history">
    <div class="ex-panel-head"><h2>실행 목록 <span class="ex-count">{visibleRows.length}건</span></h2></div>
    <div class="ex-panel-body">
      <table class="ex-table">
        <colgroup><col style="width:4.5rem" /><col style="width:6rem" /><col style="width:14rem" /><col style="width:5.5rem" /><col /><col style="width:7rem" /><col style="width:12rem" /><col style="width:7.5rem" /></colgroup>
        <thead><tr><th>실행 ID</th><th>상태</th><th>스크립트</th><th>업무</th><th>실행 명령어</th><th>실행자</th><th>시작 시각</th><th>걸린 시간</th></tr></thead>
        <tbody>
          {#each visibleRows as row (row.run_id)}
            <tr class="is-link" on:click={() => openDetail(row)}>
              <td><button class="ex-link" aria-label="실행 {row.run_id} 결과 보기" on:click|stopPropagation={() => openDetail(row)}>{row.run_id}</button></td>
              <td><span class="ex-status {STATUS_CLASS[row.status]}">{STATUS_TEXT[row.status]}</span></td>
              <td class="is-mono is-strong">{row.shell_nm}</td>
              <td>{blockName(row)}</td>
              <td class="is-mono"><span class="ex-one-line" title={commandOf(row)}>{commandOf(row)}</span></td>
              <td>{row.run_user}</td>
              <td class="whitespace-nowrap">{row.start_dt}</td>
              <td class="whitespace-nowrap">{elapsedText(row)}</td>
            </tr>
          {:else}
            <tr><td colspan="8" class="ex-none">{emptyText}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>

  {#if detail}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pop-overlay" on:click|self={closeDetail}>
      <div class="pop is-wide" role="dialog" aria-modal="true" aria-labelledby="history-title">
        <header>
          <h2 id="history-title">실행 결과 · {detail.shell_nm} <small>실행 ID {detail.run_id}</small></h2>
          <button class="pop-close" on:click={closeDetail} aria-label="닫기">×</button>
        </header>
        <div class="pop-body">
          <div class="ex-run">
            <div class="ex-run-head">
              <span class="ex-status {STATUS_CLASS[detail.status]}">{STATUS_TEXT[detail.status]}</span>
              {#if blockName(detail)}<strong>{blockName(detail)}</strong>{/if}
              {#if detail.exit_code !== null}<span>종료 코드 {detail.exit_code}</span>{/if}
              <span>실행자 {detail.run_user}</span>
              <span>{detail.start_dt} ~ {detail.end_dt ?? ""}</span>
              {#if elapsedText(detail)}<span>{elapsedText(detail)}</span>{/if}
              <code>$ {commandOf(detail)}</code>
            </div>
            {#if detail.output}
              <pre class="ex-output is-tall">{screenText(detail.output)}</pre>
            {:else}
              <p class="pop-none">{detail.status === "RUNNING" ? "아직 실행 중입니다. 출력은 실행이 끝나면 저장됩니다." : "출력된 내용이 없습니다."}</p>
            {/if}
          </div>
        </div>
        <footer><button class="pop-btn" on:click={closeDetail}>닫기</button></footer>
      </div>
    </div>
  {/if}
</section>
