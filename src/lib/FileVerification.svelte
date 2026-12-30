<script lang="ts">
  // =============================================================
  // FileVerification.svelte — 파일검증 (이관한 파일의 AS-IS 와 TO-BE 가 같은지)
  //   위: 조회조건  가운데: 파일 목록  아래: 페이지 번호
  //   이름·색: ./components/fileVerify.ts   판정 기준: servers/model/fileVerifyRules.js
  // =============================================================
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import BatchChainPager from "./components/BatchChainPager.svelte";
  import { BASIS_TEXT, EMPTY_ANSWER, RESULTS, dayText, numberText, resultOf } from "./components/fileVerify";
  import type { Code, FileAnswer } from "./components/fileVerify";
  import "./components/batchChain.css";
  import "./components/execScript.css";

  let conditions = { from: "", to: "", trnsSe: "", dept: "", bizCode: "", fileName: "", result: "" };
  let shown = { ...conditions }; // 지금 목록의 조건. 입력칸만 바꾸고 페이지를 넘겨도 같은 조건으로 봄
  let answer: FileAnswer = EMPTY_ANSWER;
  let codes: Code[] = [];
  let listElement: HTMLElement;
  let loading = false;
  let errorMessage = "";
  let codeError = "";

  $: transferTypes = codes.filter((code) => code.parent_cd === "transSe");
  $: departments = codes.filter((code) => code.parent_cd === "divCd");
  $: bizCodes = codes.filter((code) => code.parent_cd === "bizDiv" && (!conditions.dept || code.option_value1 === conditions.dept));
  $: emptyText = loading ? "조회 중입니다." : errorMessage ? "목록을 불러오지 못했습니다." : "조건에 맞는 파일이 없습니다.";
  $: hasSample = answer.rows.some((row) => row.sampleYn === "Y");
  $: typeNames = new Map(transferTypes.map((code) => [code.code_id, code.code_nm]));

  function toErrorText(error: unknown) {
    if (error instanceof TypeError) return "서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인해 주세요.";
    return (error as Error).message;
  }

  async function fetchJson(path: string) {
    const response = await fetch(`${$rooturl}${path}`);
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? "서버에서 응답을 받지 못했습니다.");
    return body;
  }

  async function loadCodes() {
    try {
      const allCodes: Code[] = await fetchJson("/comcode");
      codes = allCodes.filter((code) => code.use_yn === "Y");
    } catch (error) {
      codeError = `이관구분·부서·업무코드 목록을 불러오지 못했습니다. ${toErrorText(error)}`;
    }
  }

  /** 조회 버튼: 입력한 조건으로 1페이지부터 */
  function search() {
    shown = { ...conditions };
    return loadPage(1);
  }

  async function loadPage(page: number) {
    loading = true;
    errorMessage = "";
    try {
      answer = await fetchJson(`/fileverify?${new URLSearchParams({ ...shown, page: String(page) })}`);
      listElement?.scrollTo({ top: 0 });
    } catch (error) {
      answer = EMPTY_ANSWER;
      errorMessage = toErrorText(error);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    loadCodes();
    search();
  });
</script>

<section class="bc-page ex-page">
  <header class="ex-head">
    <h1 class="bc-title">파일검증</h1>
    <span class="ex-note">이관한 파일의 AS-IS와 TO-BE 건수가 같으면 정상입니다. 건수가 없는 파일은 크기로 비교합니다.</span>
    {#if hasSample}<span class="ex-warn">"예시"가 붙은 파일의 TO-BE 값과 결과는 지어낸 것입니다.</span>{/if}
  </header>

  <form class="q-bar" on:submit|preventDefault={search}>
    <label class="q-pill">시작일 <input type="date" bind:value={conditions.from} /></label>
    <label class="q-pill">종료일 <input type="date" bind:value={conditions.to} /></label>
    <select class="q-select" aria-label="이관구분" bind:value={conditions.trnsSe}>
      <option value="">이관구분 전체</option>
      {#each transferTypes as code (code.code_id)}<option value={code.code_id}>{code.code_nm}</option>{/each}
    </select>
    <!-- 부서를 바꾸면 업무코드는 그 부서 것만 나오므로, 먼저 고른 업무코드는 비움 -->
    <select class="q-select" aria-label="부서" bind:value={conditions.dept} on:change={() => (conditions.bizCode = "")}>
      <option value="">부서 전체</option>
      {#each departments as code (code.code_id)}<option value={code.code_id}>{code.code_nm}</option>{/each}
    </select>
    <select class="q-select" aria-label="업무코드" bind:value={conditions.bizCode}>
      <option value="">업무코드 전체</option>
      {#each bizCodes as code (code.code_id)}<option value={code.code_id}>{code.code_id}</option>{/each}
    </select>
    <input class="q-search" placeholder="파일명" aria-label="파일명" bind:value={conditions.fileName} />
    <select class="q-select" aria-label="결과" bind:value={conditions.result} on:change={search}>
      <option value="">결과 전체</option>
      {#each RESULTS as result}<option value={result.value}>{result.name}</option>{/each}
    </select>
    <button class="q-submit" disabled={loading}>{loading ? "조회 중..." : "조회"}</button>
  </form>

  {#if codeError}<p class="ex-alert is-error" role="alert">{codeError}</p>{/if}
  {#if errorMessage}<p class="ex-alert is-error" role="alert">{errorMessage}</p>{/if}

  <div class="ex-panel ex-history">
    <div class="ex-panel-head">
      <h2>이관 파일 <span class="ex-count">전체 {numberText(answer.all)}건</span></h2>
      <div class="ex-tools">
        {#each RESULTS as result}<span class="ex-status {result.className}">{result.name} {numberText(answer.counts[result.value])}</span>{/each}
      </div>
    </div>
    <div class="ex-panel-body" bind:this={listElement}>
      <table class="ex-table">
        <colgroup><col style="width:7.5rem" /><col style="width:9.5rem" /><col style="width:4.5rem" /><col style="width:5.5rem" /><col /><col style="width:7.5rem" /><col style="width:7.5rem" /><col style="width:6.5rem" /><col style="width:6.5rem" /><col style="width:4rem" /><col style="width:9rem" /></colgroup>
        <thead>
          <tr>
            <th>이관일자</th><th>이관구분</th><th>회차</th><th>업무</th><th>파일명</th>
            <th class="is-number">AS-IS 크기</th><th class="is-number">TO-BE 크기</th>
            <th class="is-number">AS-IS 건수</th><th class="is-number">TO-BE 건수</th><th>기준</th><th>결과</th>
          </tr>
        </thead>
        <tbody>
          {#each answer.rows as row (`${row.trnsDt}:${row.trnsSe}:${row.trnsDeg}:${row.seq}`)}
            <tr>
              <td class="whitespace-nowrap">{dayText(row.trnsDt)}</td>
              <td>{typeNames.get(row.trnsSe) ?? row.trnsSe}</td>
              <td>{row.trnsDeg}</td>
              <td>{row.bizCode}</td>
              <td class="is-strong"><span class="ex-one-line" title="{row.filePath}/{row.fileName}">{row.fileName}</span></td>
              <td class="is-number">{numberText(row.asisSize)}</td>
              <td class="is-number">{numberText(row.tobeSize)}</td>
              <td class="is-number">{numberText(row.asisCount)}</td>
              <td class="is-number">{numberText(row.tobeCount)}</td>
              <td>{row.basis ? BASIS_TEXT[row.basis] : "-"}</td>
              <td class="whitespace-nowrap"><span class="ex-status {resultOf(row.result).className}">{resultOf(row.result).name}</span>{#if row.sampleYn === "Y"}<span class="ex-badge">예시</span>{/if}</td>
            </tr>
          {:else}
            <tr><td colspan="11" class="ex-none">{emptyText}</td></tr>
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
    onMove={(page) => !loading && loadPage(page)}
  />
</section>

<style>
  .is-number { text-align: right; }
</style>
