<script lang="ts">
  import { onMount, tick } from "svelte";
  import { rooturl } from "../aqtstore";
  import { validateEnvCode, parseEnvCode } from "./envCodeRules.js";

  const FIELD_KEYS = ["group_code", "biz_se_cd", "code", "code_name", "env_name", "option_value1"] as const;
  type FieldKey = (typeof FIELD_KEYS)[number];

  // ---------- 타입 ----------
  type EnvCode = {
    id: number | null;
    biz_se_cd: string | null;
    code: string;
    code_name: string;
    env_code?: string;
    env_name: string;
    group_code: string;
    option_value1: string | null;
  };
  type PageResult = { total: number; page: number; size: number; rows: EnvCode[] };
  type EnvOption = { env_code: string; cnt: number };
  type SortKey = "id" | "env" | "code" | "biz" | "path";

  const PAGE_SIZES = [10, 30, 50, 100, 300, 500]; // 서버(servers/cntr/envCode.js)의 PAGE_SIZES 와 같아야 함

  const emptyForm = (): EnvCode => ({
    id: null,
    biz_se_cd: "",
    code: "",
    code_name: "",
    env_name: "",
    group_code: "env",
    option_value1: "",
  });

  // ---------- 조회 조건 / 정렬 / 페이지 ----------
  let code = "";
  let bizSeCd = "";
  let envCode = "";
  let size = 10;
  let sortKey: SortKey = "id"; // 기본: ID 최신순 (머리글을 눌러 변경)
  let sortDir: "asc" | "desc" = "desc";
  let page = 1;

  // ---------- 조회 결과 ----------
  let result: PageResult | null = null;
  let envOptions: EnvOption[] = [];
  let loading = false;
  let errorMessage = "";
  let infoMessage = "";
  let requestSeq = 0; // 늦게 도착한 이전 응답이 최신 화면을 덮어쓰지 않게 하는 번호

  // ---------- 선택(삭제용) ----------
  let selected = new Set<number>();

  // ---------- 등록/수정 팝업 ----------
  let showForm = false;
  let form = emptyForm();
  let formError = "";
  let saving = false;
  let firstInput: HTMLInputElement;
  let formEl: HTMLFormElement;
  // 입력칸별 오류 표시: 칸을 한 번 벗어났거나(touched) 저장을 눌렀을 때(submitted)부터 보여 줌
  let touched: Partial<Record<FieldKey, boolean>> = {};
  let submitted = false;
  let serverErrors: Partial<Record<FieldKey, string>> = {}; // 서버가 돌려준 항목별 오류 (중복 등 DB 확인 결과)

  $: total = result?.total ?? 0;
  $: totalPages = Math.max(1, Math.ceil(total / size));
  $: firstNo = total ? (page - 1) * size + 1 : 0;
  $: lastNo = result ? firstNo + result.rows.length - 1 : 0;
  $: pageItems = buildPageItems(page, totalPages);
  $: pageIds = (result?.rows ?? []).map((row) => row.id as number);
  $: allChecked = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  $: someChecked = !allChecked && pageIds.some((id) => selected.has(id));

  $: isEditing = form.id !== null;
  // 원본코드 "$$[XXX]/..." 에서 환경변수 추출 (DB GENERATED 컬럼과 같은 규칙)
  $: parsedCode = parseEnvCode(form.code);
  $: previewEnv = parsedCode?.env ?? "";
  $: previewOpt = parsedCode?.name ?? "";
  // 입력할 때마다 다시 검증 (서버와 같은 규칙: ./envCodeRules.js)
  $: check = validateEnvCode(form);
  $: fieldError = Object.fromEntries(
    FIELD_KEYS.map((key) => [key, serverErrors[key] || (touched[key] || submitted ? check.errors[key] ?? "" : "")]),
  ) as Record<FieldKey, string>;
  // 원본경로 추천값: 환경경로 + 원본코드의 $$[...] 뒤 경로
  $: expectedPath = parsedCode && /^(?:\/[^\s/]+)+$/.test(form.env_name.trim()) ? form.env_name.trim() + parsedCode.suffix : "";

  // 서버 요청이 하나라도 진행 중이면 로딩창을 띄움
  let pending = 0;
  $: busy = pending > 0;

  async function request<T>(url: string, init?: RequestInit): Promise<T> {
    pending += 1;
    try {
      const response = await fetch(url, init);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw Object.assign(new Error(body?.message ?? "요청에 실패했습니다."), { errors: body?.errors });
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
      const params = new URLSearchParams({ sort: sortKey, dir: sortDir, page: String(page), size: String(size) });
      if (code.trim()) params.set("code", code.trim());
      if (bizSeCd.trim()) params.set("bizSeCd", bizSeCd.trim());
      if (envCode) params.set("envCode", envCode);
      const data = await request<PageResult>(`${$rooturl}/envcode?${params}`);
      if (seq !== requestSeq) return; // 더 최신 요청이 있으면 이 응답은 버림
      result = data;
      selected = new Set();
      // 범위를 벗어난 페이지(예: 삭제로 건수가 줄어듦)면 마지막 페이지로 이동해 다시 조회
      const lastPage = Math.max(1, Math.ceil(data.total / size));
      if (page > lastPage) {
        page = lastPage;
        await load();
      }
    } catch (error) {
      if (seq !== requestSeq) return;
      errorMessage = error instanceof Error ? error.message : "환경변수 코드 조회에 실패했습니다.";
    } finally {
      if (seq === requestSeq) loading = false;
    }
  }

  async function loadEnvOptions() {
    try {
      envOptions = await request<EnvOption[]>(`${$rooturl}/envcode/envs`);
    } catch {
      envOptions = [];
    }
  }

  // 조건이 바뀌면 1페이지부터
  function search() {
    page = 1;
    infoMessage = "";
    load();
  }

  function goPage(next: number) {
    if (next < 1 || next > totalPages || next === page) return;
    page = next;
    load();
  }

  // 머리글 클릭 정렬: 같은 열이면 방향 반전, 다른 열이면 오름차순부터
  function sortBy(key: SortKey) {
    sortDir = key === sortKey ? (sortDir === "asc" ? "desc" : "asc") : "asc";
    sortKey = key;
    search();
  }

  $: sortMarks = {
    id: sortKey === "id" ? (sortDir === "asc" ? "▲" : "▼") : "",
    env: sortKey === "env" ? (sortDir === "asc" ? "▲" : "▼") : "",
    code: sortKey === "code" ? (sortDir === "asc" ? "▲" : "▼") : "",
    biz: sortKey === "biz" ? (sortDir === "asc" ? "▲" : "▼") : "",
    path: sortKey === "path" ? (sortDir === "asc" ? "▲" : "▼") : "",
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

  // ---------- 체크박스 ----------
  function toggleOne(id: number) {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    selected = next;
  }

  function toggleAll() {
    const next = new Set(selected);
    if (allChecked) pageIds.forEach((id) => next.delete(id));
    else pageIds.forEach((id) => next.add(id));
    selected = next;
  }

  async function deleteSelected() {
    if (!selected.size) return;
    const targets = (result?.rows ?? []).filter((row) => selected.has(row.id as number));
    const preview = targets.slice(0, 5).map((row) => `· ${row.code}`).join("\n");
    const more = targets.length > 5 ? `\n… 외 ${targets.length - 5}건` : "";
    if (!confirm(`선택한 ${selected.size}건을 삭제하시겠습니까?\n삭제하면 복구할 수 없습니다.\n\n${preview}${more}`)) return;
    errorMessage = "";
    infoMessage = "";
    try {
      const data = await request<{ deleted: number }>(`${$rooturl}/envcode`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected] }),
      });
      infoMessage = `${data.deleted}건을 삭제했습니다.`;
      await Promise.all([load(), loadEnvOptions()]);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "환경변수 코드 삭제에 실패했습니다.";
    }
  }

  // ---------- 등록/수정 팝업 ----------
  async function openForm(row?: EnvCode) {
    form = row ? { ...row, biz_se_cd: row.biz_se_cd ?? "", option_value1: row.option_value1 ?? "" } : emptyForm();
    formError = "";
    touched = {};
    submitted = false;
    serverErrors = {};
    showForm = true;
    await tick();
    firstInput?.focus();
  }

  function closeForm() {
    if (saving) return;
    showForm = false;
  }

  // 입력칸을 고치면 그 칸의 서버 오류는 지움 (다시 저장할 때 서버가 새로 판단)
  function edited(key: FieldKey) {
    if (serverErrors[key]) serverErrors = { ...serverErrors, [key]: "" };
    formError = "";
  }

  function blurred(key: FieldKey) {
    touched = { ...touched, [key]: true };
  }

  // 오류가 있는 첫 입력칸으로 커서 이동
  async function focusFirstError() {
    await tick();
    formEl?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }

  function applyExpectedPath() {
    form.code_name = expectedPath;
    edited("code_name");
    touched = { ...touched, code_name: true };
  }

  async function saveForm() {
    submitted = true;
    serverErrors = {};
    formError = "";
    if (Object.keys(check.errors).length) {
      formError = `입력값을 확인해 주세요. (${Object.keys(check.errors).length}건)`;
      focusFirstError();
      return;
    }
    saving = true;
    // 앞뒤 공백 제거·대문자 변환까지 마친 값으로 저장
    const payload = { id: form.id, ...check.value };
    try {
      await request<{ id: number }>(`${$rooturl}/envcode/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      infoMessage = isEditing ? `'${payload.code}' 을(를) 수정했습니다.` : `'${payload.code}' 을(를) 등록했습니다.`;
      showForm = false;
      await Promise.all([load(), loadEnvOptions()]);
    } catch (error) {
      const errors = (error as { errors?: Partial<Record<FieldKey, string>> }).errors;
      if (errors) {
        serverErrors = errors;
        formError = "입력값을 확인해 주세요.";
        focusFirstError();
      } else {
        formError = error instanceof Error ? error.message : "환경변수 코드 저장에 실패했습니다.";
      }
    } finally {
      saving = false;
    }
  }

  onMount(() => {
    load();
    loadEnvOptions();
  });
</script>

<svelte:window on:keydown={(event) => showForm && event.key === "Escape" && closeForm()} />

<!--
  환경변수 코드(env_code) 관리 — 배치 체인 화면과 같은 구성
  - 화면 높이 고정: 표 영역이 남는 높이를 모두 차지하고 그 안에서만 스크롤
  - 상단 메뉴(nav) 높이 h-16(4rem)+테두리 → 4.25rem 을 뺌
-->
{#if busy}
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="status" aria-live="polite">
    <div class="flex items-center gap-3 rounded-lg border border-gray-600 bg-gray-800 px-6 py-4 text-sm text-gray-100 shadow-xl">
      <span class="h-5 w-5 animate-spin rounded-full border-2 border-gray-500 border-t-sky-400"></span>
      처리 중입니다...
    </div>
  </div>
{/if}

<section class="mx-auto flex h-full w-[96%] flex-col gap-2 py-2 text-gray-100">
  <!-- 제목 + 건수 -->
  <header class="flex flex-none items-center justify-between gap-3">
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 class="whitespace-nowrap text-lg font-semibold">환경변수 코드 관리</h1>
      <span class="text-sm text-gray-300">{#if result}조회 결과: {result.total}건{/if}</span>
      <span
        class="cursor-help text-xs text-sky-300"
        title="[수정]을 누르면 수정 팝업이 열립니다. 왼쪽 체크박스로 여러 건을 골라 [선택 삭제]할 수 있습니다. 표 머리글(ID / 업무코드 / 원본코드 / 원본경로 / 환경변수)을 누르면 정렬되고, 다시 누르면 방향이 바뀝니다."
      >ⓘ 사용법</span>
    </div>
  </header>

  <!-- 조회 조건 (한 줄) -->
  <div class="q-bar">
    <label class="q-field">
      <select aria-label="환경변수" class="q-select" bind:value={envCode} on:change={search}>
        <option value="">환경변수 전체</option>
        {#each envOptions as option}
          <option value={option.env_code}>{option.env_code} ({option.cnt})</option>
        {/each}
      </select>
    </label>
    <label class="q-field">
      <input aria-label="원본코드/경로"
        class="q-search"
        placeholder="원본코드 또는 경로 검색"
        bind:value={code}
        on:keydown={(event) => event.key === "Enter" && search()}
      />
    </label>
    <label class="q-field">
      <input aria-label="업무코드"
        class="q-search is-short"
        placeholder="업무코드"
        bind:value={bizSeCd}
        on:keydown={(event) => event.key === "Enter" && search()}
      />
    </label>
    <label class="q-field">
      <select aria-label="페이지당" class="q-select" bind:value={size} on:change={search}>
        {#each PAGE_SIZES as option}
          <option value={option}>{option}개씩</option>
        {/each}
      </select>
    </label>
    <button class="q-submit" on:click={search} disabled={loading}>{loading ? "조회 중..." : "조회"}</button>
    <div class="q-actions">
      <button
        class="q-btn is-danger"
        on:click={deleteSelected}
        disabled={!selected.size}
      >선택 삭제{selected.size ? ` (${selected.size})` : ""}</button>
      <button class="q-btn" on:click={() => openForm()}>등록</button>
    </div>
  </div>

  {#if errorMessage}
    <p class="flex-none rounded border border-red-500 bg-red-950/40 px-3 py-2 text-sm text-red-200" role="alert">{errorMessage}</p>
  {:else if infoMessage}
    <p class="flex-none rounded border border-emerald-600 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200" role="status">{infoMessage}</p>
  {/if}

  <!-- 데이터 영역: 남는 높이를 모두 차지, 내부 스크롤, 머리글 고정 -->
  <div class="min-h-0 flex-1 overflow-auto rounded-lg border border-gray-600 bg-gray-900">
    <table class="w-full table-fixed border-separate border-spacing-0 text-left text-sm">
      <colgroup>
        <col style="width: 2.75rem" /><col style="width: 4.5rem" /><col style="width: 5rem" /><col style="width: 6.5rem" /><col style="width: 22%" />
        <col /><col style="width: 11rem" /><col style="width: 16%" /><col style="width: 9rem" /><col style="width: 5.5rem" />
      </colgroup>
      <thead>
        <tr class="text-gray-100">
          <th class="th text-center">
            <input
              type="checkbox"
              class="h-4 w-4 cursor-pointer align-middle"
              checked={allChecked}
              indeterminate={someChecked}
              disabled={!pageIds.length}
              aria-label="이 페이지 전체 선택"
              on:change={toggleAll}
            />
          </th>
          <th class="th sortable" on:click={() => sortBy("id")}>ID <span class="mark">{sortMarks.id}</span></th>
          <th class="th">분류</th>
          <th class="th sortable" on:click={() => sortBy("biz")}>업무코드 <span class="mark">{sortMarks.biz}</span></th>
          <th class="th sortable" on:click={() => sortBy("code")}>원본코드 <span class="mark">{sortMarks.code}</span></th>
          <th class="th sortable" on:click={() => sortBy("path")}>원본경로 <span class="mark">{sortMarks.path}</span></th>
          <th class="th sortable" on:click={() => sortBy("env")}>환경변수 <span class="mark">{sortMarks.env}</span></th>
          <th class="th">환경경로</th>
          <th class="th">변수명</th>
          <th class="th"></th>
        </tr>
      </thead>
      <tbody>
        {#if !result}
          <tr><td class="p-8 text-center text-gray-300" colspan="10">{loading ? "조회 중입니다." : "조회 결과가 없습니다."}</td></tr>
        {:else if !result.rows.length}
          <tr><td class="p-8 text-center text-gray-300" colspan="10">{loading ? "조회 중입니다." : "조회된 환경변수 코드가 없습니다."}</td></tr>
        {:else}
          {#each result.rows as row (row.id)}
            {@const checked = selected.has(row.id as number)}
            <tr class={checked ? "bg-blue-900/40" : "hover:bg-gray-700/60"}>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <td class="td cursor-pointer text-center" on:click={() => toggleOne(row.id as number)}>
                <input
                  type="checkbox"
                  class="h-4 w-4 cursor-pointer align-middle"
                  {checked}
                  aria-label="{row.code} 선택"
                  on:click|stopPropagation
                  on:change={() => toggleOne(row.id as number)}
                />
              </td>
              <td class="td text-gray-400">{row.id}</td>
              <td class="td text-gray-300">{row.group_code}</td>
              <td class="td">{row.biz_se_cd ?? ""}</td>
              <td class="td break-all font-mono">{row.code}</td>
              <td class="td break-all font-mono text-emerald-300">{row.code_name}</td>
              <td class="td break-all"><span class="rounded bg-gray-700 px-2 py-0.5 font-mono text-xs">{row.env_code}</span></td>
              <td class="td break-all font-mono text-gray-300">{row.env_name}</td>
              <td class="td break-all">{row.option_value1 ?? ""}</td>
              <td class="td text-center">
                <button
                  class="rounded border border-gray-500 bg-gray-700 px-2 py-0.5 text-xs hover:border-sky-400"
                  on:click|stopPropagation={() => openForm(row)}
                >수정</button>
              </td>
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>

  <!-- 페이징 (하단 고정) -->
  <div class="flex flex-none flex-wrap items-center justify-between gap-3 px-1 text-sm text-gray-300">
    <span>{firstNo}–{lastNo} / 총 {total}건</span>
    <span class="flex flex-wrap items-center gap-1">
      <button class="pg disabled:opacity-40" disabled={page === 1} on:click={() => goPage(1)} aria-label="처음">«</button>
      <button class="pg disabled:opacity-40" disabled={page === 1} on:click={() => goPage(page - 1)} aria-label="이전">‹</button>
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
      <button class="pg disabled:opacity-40" disabled={page === totalPages} on:click={() => goPage(page + 1)} aria-label="다음">›</button>
      <button class="pg disabled:opacity-40" disabled={page === totalPages} on:click={() => goPage(totalPages)} aria-label="마지막">»</button>
    </span>
    <span>{page} / {totalPages} 페이지</span>
  </div>
</section>

<!-- 등록/수정 팝업 -->
{#if showForm}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="pop-overlay" on:click|self={closeForm}>
    <form
      class="pop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="env-form-title"
      novalidate
      bind:this={formEl}
      on:submit|preventDefault={saveForm}
    >
      <header>
        <h2 id="env-form-title">
          {isEditing ? "환경변수 코드 수정" : "환경변수 코드 등록"}
          {#if isEditing}<small>(ID {form.id})</small>{/if}
        </h2>
        <button type="button" class="pop-close" on:click={closeForm} aria-label="닫기">×</button>
      </header>

      <div class="pop-body">
        {#if formError}
          <p class="pop-alert" role="alert">{formError}</p>
        {/if}

        <div class="pop-cols">
          <label class="pop-field"><span>분류 <b>*</b></span>
            <input
              aria-invalid={!!fieldError.group_code}
              bind:this={firstInput} bind:value={form.group_code} maxlength="50" placeholder="env"
              on:input={() => edited("group_code")} on:blur={() => blurred("group_code")}
            />
            {#if fieldError.group_code}<span class="pop-err">{fieldError.group_code}</span>{/if}
          </label>
          <label class="pop-field"><span>업무코드</span>
            <input
              class="uppercase" aria-invalid={!!fieldError.biz_se_cd}
              bind:value={form.biz_se_cd} maxlength="50" placeholder="MAN"
              on:input={() => edited("biz_se_cd")} on:blur={() => blurred("biz_se_cd")}
            />
            {#if fieldError.biz_se_cd}<span class="pop-err">{fieldError.biz_se_cd}</span>{/if}
          </label>
        </div>
        <label class="pop-field"><span>원본코드 <b>*</b></span>
          <input
            class="font-mono" aria-invalid={!!fieldError.code}
            bind:value={form.code} maxlength="100" placeholder="$$[DR_UN_SYB]/MAN"
            on:input={() => edited("code")} on:blur={() => blurred("code")}
          />
          {#if fieldError.code}
            <span class="pop-err">{fieldError.code}</span>
          {:else}
            <span class="pop-hint" class:is-on={previewEnv}>환경변수: {previewEnv || "-"} (원본코드에서 자동 생성)</span>
          {/if}
        </label>
        <label class="pop-field"><span>원본경로 <b>*</b></span>
          <input
            class="font-mono" aria-invalid={!!fieldError.code_name}
            bind:value={form.code_name} maxlength="100" placeholder={expectedPath || "/fsshare21/batch/unload/MAN"}
            on:input={() => edited("code_name")} on:blur={() => blurred("code_name")}
          />
          {#if fieldError.code_name}<span class="pop-err">{fieldError.code_name}</span>{/if}
          {#if expectedPath && form.code_name.trim() !== expectedPath}
            <span class="pop-hint">
              환경경로 + 원본코드 경로 = <span class="font-mono text-sky-300">{expectedPath}</span>
              <button type="button" class="ml-1 rounded border border-sky-500 px-1.5 text-sky-300 hover:bg-sky-900" on:click={applyExpectedPath}>적용</button>
            </span>
          {/if}
        </label>
        <label class="pop-field"><span>환경경로 <b>*</b></span>
          <input
            class="font-mono" aria-invalid={!!fieldError.env_name}
            bind:value={form.env_name} maxlength="100" placeholder="/fsshare21/batch/unload"
            on:input={() => edited("env_name")} on:blur={() => blurred("env_name")}
          />
          {#if fieldError.env_name}<span class="pop-err">{fieldError.env_name}</span>{/if}
        </label>
        <label class="pop-field"><span>변수명</span>
          <input
            class="font-mono" aria-invalid={!!fieldError.option_value1}
            bind:value={form.option_value1} maxlength="100" placeholder={previewOpt || "비우면 자동 입력"}
            on:input={() => edited("option_value1")} on:blur={() => blurred("option_value1")}
          />
          {#if fieldError.option_value1}<span class="pop-err">{fieldError.option_value1}</span>{/if}
        </label>
        <p class="pop-hint">
          앞뒤 공백은 저장할 때 지워지고, 업무코드는 대문자로 저장됩니다. 변수명을 비워 두면 환경변수에서 $$, [, ] 를 뺀 값(예: DR_UN_SYB)으로 저장됩니다.
        </p>
      </div>

      <footer>
        <button type="button" class="pop-btn" on:click={closeForm} disabled={saving}>취소</button>
        <button type="submit" class="pop-btn is-primary" disabled={saving}>{saving ? "저장 중..." : isEditing ? "수정" : "등록"}</button>
      </footer>
    </form>
  </div>
{/if}

<style>
  .th {
    position: sticky;
    top: 0;
    z-index: 10;
    border-bottom: 1px solid rgb(var(--c-line));
    background: rgb(var(--c-head));
    padding: 0.75rem;
    white-space: nowrap;
  }
  .sortable {
    cursor: pointer;
    user-select: none;
  }
  .sortable:hover {
    background: rgb(var(--c-button));
  }
  .mark {
    font-size: var(--f-label);
    color: rgb(var(--c-blue));
  }
  .td {
    border-top: 1px solid rgb(var(--c-line));
    padding: 0.6rem 0.75rem;
  }
  .pg {
    min-width: 2rem;
    border: 1px solid transparent;
    border-radius: 0.625rem;
    background: rgb(var(--c-button));
    padding: 0.25rem 0.5rem;
  }
</style>
