<script lang="ts">
  // =============================================================
  // 스크립트 실행 관리 — exec_script_info / exec_script_params / exec_params_value CRUD
  //   위 왼쪽: 실행명령어(스크립트)  위 오른쪽: 선택한 스크립트의 파라메터  아래: 실행파라메터정보(값)
  //   검증 규칙: ./execScriptRules.js (서버와 공용)
  // =============================================================
  import { onMount, tick } from "svelte";
  import { rooturl } from "../aqtstore";
  import { validateScript, validateParam, validateValue, expandParent } from "./execScriptRules.js";

  type Script = { id: number; shell_nm: string; path: string; use_yn: string; script_desc: string; param_cnt: number };
  type Param = { parent_id: number; id: number; type: string; is_editable: string; sort_ord: number };
  type Value = { biz_se_cd: string; param_type: string; param_value: string };
  type Options = { types: string[]; bizCodes: { code_id: string; code_nm: string }[] };
  type Kind = "script" | "param" | "value";

  const LABELS: Record<Kind, string> = { script: "실행명령어", param: "명령어 파라메터", value: "실행파라메터정보" };

  let scripts: Script[] = [];
  let params: Param[] = [];
  let values: Value[] = [];
  let options: Options = { types: [], bizCodes: [] };
  let selectedScript: Script | null = null;
  let valueType = ""; // 값 목록 조건: 파라메터유형
  let valueBiz = ""; // 값 목록 조건: 업무코드
  let checkedValues = new Set<string>();

  let errorMessage = "";
  let infoMessage = "";
  let pending = 0;
  $: busy = pending > 0;

  // ---------- 등록/수정 팝업 (세 테이블 공용) ----------
  let formKind: Kind | null = null;
  let form: Record<string, any> = {};
  let original: Value | null = null; // 값 수정 시 원래 키
  let touched: Record<string, boolean> = {};
  let submitted = false;
  let serverErrors: Record<string, string> = {};
  let formError = "";
  let saving = false;
  let firstInput: HTMLInputElement | HTMLSelectElement;

  $: check =
    formKind === "script" ? validateScript(form) : formKind === "param" ? validateParam(form) : formKind === "value" ? checkValue(form, options) : { errors: {} as Record<string, string> };

  // 값: 공통 규칙 + 업무코드는 공통코드(bizDiv)에 있어야 함 (서버도 같은 확인)
  function checkValue(input: Record<string, any>, opts: Options) {
    const result = validateValue(input);
    const biz = result.value.biz_se_cd;
    if (!result.errors.biz_se_cd && opts.bizCodes.length && !opts.bizCodes.some((c) => c.code_id.toUpperCase() === biz)) {
      result.errors.biz_se_cd = `공통코드(bizDiv)에 없는 업무코드입니다: ${biz}`;
    }
    return result;
  }
  $: fieldError = Object.fromEntries(
    Object.keys(form).map((key) => [key, serverErrors[key] || (touched[key] || submitted ? (check.errors as Record<string, string>)[key] ?? "" : "")]),
  ) as Record<string, string>;

  const valueKey = (v: Value) => `${v.biz_se_cd}\u0000${v.param_type}`;
  $: allValuesChecked = values.length > 0 && values.every((v) => checkedValues.has(valueKey(v)));

  async function request<T>(url: string, init?: RequestInit): Promise<T> {
    pending += 1;
    try {
      const response = await fetch(`${$rooturl}/execscript${url}`, init);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw Object.assign(new Error(body?.message ?? "요청에 실패했습니다."), { errors: body?.errors });
      return body as T;
    } finally {
      pending -= 1;
    }
  }
  const jsonInit = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  function showError(error: unknown, fallback: string) {
    infoMessage = "";
    errorMessage = error instanceof Error ? error.message : fallback;
  }
  function showInfo(message: string) {
    errorMessage = "";
    infoMessage = message;
  }

  async function loadScripts(keepId: number | null = selectedScript?.id ?? null) {
    try {
      scripts = await request<Script[]>("/scripts");
      selectedScript = scripts.find((s) => s.id === keepId) ?? null;
      await loadParams();
    } catch (error) {
      showError(error, "스크립트 목록 조회에 실패했습니다.");
    }
  }

  async function loadParams() {
    params = selectedScript ? await request<Param[]>(`/scripts/${selectedScript.id}/params`).catch((error) => (showError(error, ""), [])) : [];
  }

  async function loadValues() {
    try {
      const query = new URLSearchParams();
      if (valueType) query.set("paramType", valueType);
      if (valueBiz.trim()) query.set("bizSeCd", valueBiz.trim());
      values = await request<Value[]>(`/values?${query}`);
      checkedValues = new Set();
    } catch (error) {
      showError(error, "파라메터 값 조회에 실패했습니다.");
    }
  }

  async function loadOptions() {
    options = await request<Options>("/values/options").catch(() => ({ types: [], bizCodes: [] }));
  }

  async function selectScript(script: Script) {
    selectedScript = script;
    await loadParams();
  }

  // 파라메터를 누르면 아래 값 목록을 그 유형으로 거름 ($ 파라메터는 값이 없으므로 제외)
  async function selectParam(param: Param) {
    if (expandParent(param.type)) return;
    valueType = param.type;
    await loadValues();
  }

  // ---------- 팝업 ----------
  async function openForm(kind: Kind, row: Record<string, any> | null = null) {
    formKind = kind;
    touched = {};
    submitted = false;
    serverErrors = {};
    formError = "";
    original = null;
    if (kind === "script") {
      form = row ? { id: row.id, shell_nm: row.shell_nm, path: row.path, use_yn: row.use_yn, script_desc: row.script_desc } : { id: null, shell_nm: "", path: "", use_yn: "Y", script_desc: "" };
    } else if (kind === "param") {
      const nextOrd = Math.max(0, ...params.map((p) => Number(p.sort_ord))) + 1;
      form = row ? { id: row.id, type: row.type, is_editable: row.is_editable, sort_ord: row.sort_ord } : { id: null, type: "", is_editable: "N", sort_ord: nextOrd };
    } else {
      original = row ? { biz_se_cd: row.biz_se_cd, param_type: row.param_type, param_value: row.param_value } : null;
      form = row ? { biz_se_cd: row.biz_se_cd, param_type: row.param_type, param_value: row.param_value } : { biz_se_cd: valueBiz.trim().toUpperCase(), param_type: valueType, param_value: "" };
      await loadOptions();
    }
    await tick();
    firstInput?.focus();
  }

  function closeForm() {
    if (!saving) formKind = null;
  }

  function edited(key: string) {
    if (serverErrors[key]) serverErrors = { ...serverErrors, [key]: "" };
  }
  function blurred(key: string) {
    touched = { ...touched, [key]: true };
  }

  async function saveForm() {
    submitted = true;
    serverErrors = {};
    formError = "";
    if (Object.keys(check.errors).length) return;
    saving = true;
    try {
      if (formKind === "script") {
        const result = await request<{ id: number }>("/scripts/save", jsonInit("POST", form));
        showInfo(`스크립트를 ${form.id ? "수정" : "등록"}했습니다.`);
        formKind = null;
        await loadScripts(result.id);
      } else if (formKind === "param") {
        await request("/params/save", jsonInit("POST", { ...form, parent_id: selectedScript?.id }));
        showInfo(`파라메터를 ${form.id ? "수정" : "등록"}했습니다.`);
        formKind = null;
        await loadScripts();
      } else if (formKind === "value") {
        await request("/values/save", jsonInit("POST", { ...form, original }));
        showInfo(`파라메터 값을 ${original ? "수정" : "등록"}했습니다.`);
        formKind = null;
        await loadValues();
      }
    } catch (error: any) {
      if (error?.errors) serverErrors = error.errors;
      formError = error instanceof Error ? error.message : "저장에 실패했습니다.";
    } finally {
      saving = false;
    }
  }

  // ---------- 삭제 ----------
  async function removeScript(script: Script) {
    if (!confirm(`스크립트 '${script.shell_nm}' 을(를) 삭제할까요?\n이 스크립트의 파라메터 ${script.param_cnt}건도 함께 삭제됩니다.`)) return;
    try {
      await request(`/scripts/${script.id}`, { method: "DELETE" });
      showInfo(`스크립트 '${script.shell_nm}' 을(를) 삭제했습니다.`);
      await loadScripts(selectedScript?.id === script.id ? null : selectedScript?.id ?? null);
    } catch (error) {
      showError(error, "스크립트 삭제에 실패했습니다.");
    }
  }

  async function removeParam(param: Param) {
    if (!confirm(`파라메터 '${param.type}' 을(를) 삭제할까요?`)) return;
    try {
      await request(`/params/${param.id}`, { method: "DELETE" });
      showInfo(`파라메터 '${param.type}' 을(를) 삭제했습니다.`);
      await loadScripts();
    } catch (error) {
      showError(error, "파라메터 삭제에 실패했습니다.");
    }
  }

  async function removeValues() {
    const keys = values.filter((v) => checkedValues.has(valueKey(v))).map((v) => ({ biz_se_cd: v.biz_se_cd, param_type: v.param_type }));
    if (!keys.length || !confirm(`선택한 파라메터 값 ${keys.length}건을 삭제할까요?`)) return;
    try {
      const result = await request<{ deleted: number }>("/values", jsonInit("DELETE", { keys }));
      showInfo(`파라메터 값 ${result.deleted}건을 삭제했습니다.`);
      await loadValues();
    } catch (error) {
      showError(error, "파라메터 값 삭제에 실패했습니다.");
    }
  }

  // ---------- .dat(CSV) 업로드 ----------
  let importInput: HTMLInputElement;
  let showGuide = false;

  function downloadTemplate() {
    const contents = [
      "BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE",
      ...options.bizCodes.flatMap((code) =>
        (options.types.length ? options.types : ["path"]).map((type) => `${code.code_id},${type},`),
      ),
      "",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", contents], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "exec_params_value_template.dat";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  // UTF-8 이 아니면 (엑셀에서 저장한 CSV 등) EUC-KR 로 읽음
  async function readText(file: File) {
    const buffer = await file.arrayBuffer();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      return new TextDecoder("euc-kr").decode(buffer);
    }
  }

  async function importValues(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ""; // 같은 파일을 다시 골라도 change 가 일어나게
    if (!file) return;
    // 엑셀 원본(.xlsx: ZIP "PK", .xls: OLE D0 CF 11 E0)은 CSV 로 저장해서 올려야 함
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const isZip = head[0] === 0x50 && head[1] === 0x4b;
    const isOle = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;
    if (isZip || isOle || /\.xls[xmb]?$/i.test(file.name)) {
      showError(new Error(`'${file.name}' 은(는) 엑셀 파일이라 바로 올릴 수 없습니다. 엑셀에서 [파일 › 다른 이름으로 저장 › CSV UTF-8(쉼표로 분리)] 로 저장한 뒤 그 파일을 올려 주세요.`), "");
      showGuide = true;
      return;
    }
    if (!confirm(`'${file.name}' 의 값을 등록할까요?\n같은 업무코드·파라메터유형이 이미 있으면 파일의 값으로 바뀝니다.\n파일에 오류가 하나라도 있으면 아무것도 등록하지 않습니다.`)) return;
    try {
      const result = await request<{ total: number; inserted: number; updated: number; unchanged: number }>("/values/import", {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: await readText(file),
      });
      showInfo(`'${file.name}' ${result.total}건 처리: 신규 ${result.inserted}건, 변경 ${result.updated}건, 같은 값 ${result.unchanged}건`);
      await Promise.all([loadValues(), loadOptions()]);
    } catch (error) {
      showError(error, "파일 등록에 실패했습니다.");
    }
  }

  function toggleValue(v: Value) {
    const key = valueKey(v);
    checkedValues.has(key) ? checkedValues.delete(key) : checkedValues.add(key);
    checkedValues = checkedValues;
  }
  function toggleAllValues() {
    checkedValues = allValuesChecked ? new Set() : new Set(values.map(valueKey));
  }

  onMount(async () => {
    await Promise.all([loadScripts(), loadValues(), loadOptions()]);
  });
</script>

{#if busy}
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="status" aria-live="polite">
    <div class="flex items-center gap-3 rounded-lg border border-gray-600 bg-gray-800 px-6 py-4 text-sm text-gray-100 shadow-xl">
      <span class="h-5 w-5 animate-spin rounded-full border-2 border-gray-500 border-t-sky-400"></span>
      처리 중입니다...
    </div>
  </div>
{/if}

<section class="mx-auto flex h-[calc(100dvh-4.25rem)] w-[96%] flex-col gap-2 py-2 text-gray-100">
  <header class="flex flex-none flex-wrap items-baseline gap-x-3">
    <h1 class="text-lg font-semibold">스크립트 실행 관리</h1>
    <span
      class="cursor-help text-xs text-sky-300"
      title="스크립트를 누르면 오른쪽에 파라메터가 나옵니다. 파라메터를 누르면 아래 값 목록이 그 유형으로 걸러집니다. 파라메터유형을 $bizDiv 처럼 $ 로 시작하면 공통코드(부모코드 bizDiv) 항목 수만큼 실행 블록이 만들어지고, 나머지 값은 블록의 코드(업무코드)로 아래 값 목록에서 찾습니다."
    >ⓘ 사용법</span>
  </header>

  {#if errorMessage}
    <p class="max-h-48 flex-none overflow-auto whitespace-pre-line rounded border border-red-500 bg-red-950/40 px-3 py-2 text-sm text-red-200" role="alert">{errorMessage}</p>
  {:else if infoMessage}
    <p class="flex-none rounded border border-emerald-600 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200" role="status">{infoMessage}</p>
  {/if}

  <div class="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-5 lg:grid-rows-2">
    <!-- 1. 실행명령어 -->
    <div class="panel lg:col-span-3">
      <div class="panel-head">
        <h2>1. 실행명령어 <span class="cnt">{scripts.length}건</span></h2>
        <button class="btn" on:click={() => openForm("script")}>등록</button>
      </div>
      <div class="panel-body">
        <table class="tbl">
          <colgroup><col style="width:3.5rem" /><col style="width:22%" /><col /><col style="width:3.5rem" /><col style="width:30%" /><col style="width:4rem" /><col style="width:7.5rem" /></colgroup>
          <thead><tr><th>ID</th><th>스크립트명</th><th>실행경로</th><th>사용</th><th>설명</th><th>파라메터</th><th></th></tr></thead>
          <tbody>
            {#each scripts as script (script.id)}
              <tr class={selectedScript?.id === script.id ? "bg-blue-900/50" : "cursor-pointer hover:bg-gray-700/60"} on:click={() => selectScript(script)}>
                <td class="text-gray-400">{script.id}</td>
                <td class="break-all font-mono">{script.shell_nm}</td>
                <td class="break-all font-mono text-gray-300">{script.path}</td>
                <td class={script.use_yn === "Y" ? "text-emerald-300" : "text-gray-400"}>{script.use_yn}</td>
                <td class="text-gray-300">{script.script_desc}</td>
                <td class="text-center">{script.param_cnt}</td>
                <td class="whitespace-nowrap text-right">
                  <button class="btn-sm" on:click|stopPropagation={() => openForm("script", script)}>수정</button>
                  <button class="btn-sm btn-del" on:click|stopPropagation={() => removeScript(script)}>삭제</button>
                </td>
              </tr>
            {:else}
              <tr><td colspan="7" class="py-6 text-center text-gray-400">등록된 스크립트가 없습니다.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>

    <!-- 2. 명령어 파라메터 -->
    <div class="panel lg:col-span-2">
      <div class="panel-head">
        <h2>2. 명령어 파라메터 {#if selectedScript}<span class="cnt font-mono">{selectedScript.shell_nm} · {params.length}건</span>{/if}</h2>
        <button class="btn" on:click={() => openForm("param")} disabled={!selectedScript}>등록</button>
      </div>
      <div class="panel-body">
        {#if !selectedScript}
          <p class="py-6 text-center text-sm text-gray-400">왼쪽에서 스크립트를 선택해 주세요.</p>
        {:else}
          <table class="tbl">
            <colgroup><col style="width:3.5rem" /><col /><col style="width:5rem" /><col style="width:7.5rem" /></colgroup>
            <thead><tr><th>순서</th><th>파라메터유형</th><th>수정가능</th><th></th></tr></thead>
            <tbody>
              {#each params as param (param.id)}
                {@const parent = expandParent(param.type)}
                <tr class="{!parent && valueType === param.type ? 'bg-blue-900/40' : ''} {parent ? '' : 'cursor-pointer hover:bg-gray-700/60'}" on:click={() => selectParam(param)}>
                  <td class="text-center">{param.sort_ord}</td>
                  <td class="font-mono">
                    {param.type}
                    {#if parent}<span class="ml-1 rounded bg-amber-900/60 px-1.5 text-xs text-amber-200" title="공통코드 부모코드 {parent} 목록으로 실행 블록을 만듭니다">공통코드 {parent}</span>{/if}
                  </td>
                  <td class="text-center {param.is_editable === 'Y' ? 'text-emerald-300' : 'text-gray-400'}">{param.is_editable}</td>
                  <td class="whitespace-nowrap text-right">
                    <button class="btn-sm" on:click|stopPropagation={() => openForm("param", param)}>수정</button>
                    <button class="btn-sm btn-del" on:click|stopPropagation={() => removeParam(param)}>삭제</button>
                  </td>
                </tr>
              {:else}
                <tr><td colspan="4" class="py-6 text-center text-gray-400">등록된 파라메터가 없습니다.</td></tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </div>

    <!-- 3. 실행파라메터정보 -->
    <div class="panel lg:col-span-5">
      <div class="panel-head">
        <h2>3. 실행파라메터정보 <span class="cnt">{values.length}건</span></h2>
        <div class="flex flex-wrap items-center gap-2">
          <select class="inp h-8 w-40" bind:value={valueType} on:change={loadValues} aria-label="파라메터유형">
            <option value="">파라메터유형 전체</option>
            {#each options.types as type}<option value={type}>{type}</option>{/each}
          </select>
          <input class="inp h-8 w-32 uppercase" placeholder="업무코드" bind:value={valueBiz} on:keydown={(e) => e.key === "Enter" && loadValues()} aria-label="업무코드" />
          <button class="btn" on:click={loadValues}>조회</button>
          <button class="btn btn-del" on:click={removeValues} disabled={!checkedValues.size}>선택 삭제{checkedValues.size ? ` (${checkedValues.size})` : ""}</button>
          <button class="btn" on:click={() => openForm("value")}>등록</button>
          <span class="mx-1 h-6 border-l border-gray-600"></span>
          <button class="btn" on:click={downloadTemplate} title="BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE 형식의 예시 파일">양식</button>
          <button class="btn" on:click={() => importInput.click()} title="CSV 형식 .dat 파일로 여러 건 등록 (같은 업무코드·파라메터유형은 값을 덮어씀)">.dat 업로드</button>
          <button class="btn !border-sky-600 text-sky-300" on:click={() => (showGuide = true)}>ⓘ 업로드 안내</button>
          <input bind:this={importInput} class="hidden" type="file" accept=".dat,.csv,text/csv,text/plain" on:change={importValues} />
        </div>
      </div>
      <div class="panel-body">
        <table class="tbl">
          <colgroup><col style="width:2.75rem" /><col style="width:9rem" /><col style="width:12rem" /><col /><col style="width:4.5rem" /></colgroup>
          <thead>
            <tr>
              <th class="text-center"><input type="checkbox" class="h-4 w-4 cursor-pointer" checked={allValuesChecked} disabled={!values.length} on:change={toggleAllValues} aria-label="전체 선택" /></th>
              <th>업무코드</th><th>파라메터유형</th><th>파라메터값</th><th></th>
            </tr>
          </thead>
          <tbody>
            {#each values as value (valueKey(value))}
              {@const checked = checkedValues.has(valueKey(value))}
              <tr class={checked ? "bg-blue-900/40" : "hover:bg-gray-700/60"}>
                <td class="text-center"><input type="checkbox" class="h-4 w-4 cursor-pointer" {checked} on:change={() => toggleValue(value)} aria-label="{value.biz_se_cd} {value.param_type} 선택" /></td>
                <td>{value.biz_se_cd}</td>
                <td class="font-mono">{value.param_type}</td>
                <td class="break-all font-mono text-emerald-300">{value.param_value}</td>
                <td class="text-right"><button class="btn-sm" on:click={() => openForm("value", value)}>수정</button></td>
              </tr>
            {:else}
              <tr><td colspan="5" class="py-6 text-center text-gray-400">조회된 파라메터 값이 없습니다.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</section>

<!-- .dat 업로드 안내 -->
{#if showGuide}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" on:click|self={() => (showGuide = false)}>
    <div class="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-lg border border-gray-600 bg-gray-800 text-sm text-gray-100 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <header class="flex items-center justify-between border-b border-gray-600 px-4 py-3">
        <h2 id="guide-title" class="font-semibold">실행파라메터정보 .dat 업로드 안내</h2>
        <button class="px-2 text-xl leading-none text-gray-400 hover:text-white" on:click={() => (showGuide = false)} aria-label="닫기">×</button>
      </header>
      <div class="space-y-4 px-5 py-4 leading-relaxed">
        <section>
          <h3 class="guide-h">1. 파일 형식</h3>
          <ul class="guide-list">
            <li>쉼표(,)로 구분한 텍스트 파일 (확장자 .dat 또는 .csv), 문자 인코딩 <b>UTF-8</b></li>
            <li>첫 줄은 반드시 아래 머리글, 둘째 줄부터 1줄에 값 1건</li>
          </ul>
          <pre class="mt-2 rounded bg-black px-3 py-2 font-mono text-xs text-gray-100">BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE
TAA,path,/home/asis-src/01_TAA
TAB,path,/home/asis-src/02_TAB
TAB,src_svr,src_server</pre>
          <ul class="guide-list mt-2">
            <li><b>BIZ_SE_CD</b> 업무코드 — 공통코드(bizDiv)에 등록된 코드만 ({options.bizCodes.map((c) => c.code_id).join(", ") || "-"})</li>
            <li><b>PARAM_TYPE</b> 파라메터유형 — 영문·숫자·_ ($ 로 시작하는 유형은 등록하지 않음)</li>
            <li><b>PARAM_VALUE</b> 파라메터값 — 쉼표가 들어가면 "..." 로 감싸기 (예: <span class="font-mono">"/a,b"</span>)</li>
          </ul>
          <p class="mt-2 text-xs text-gray-400">[양식] 버튼을 누르면 업무코드 × 파라메터유형이 채워진 양식 파일을 받을 수 있습니다.</p>
        </section>

        <section>
          <h3 class="guide-h">2. 엑셀에서 만들 때</h3>
          <p class="mb-1 text-amber-200">엑셀 파일(.xlsx / .xls)은 그대로 올릴 수 없습니다. CSV 로 저장한 파일을 올려 주세요.</p>
          <ol class="guide-list list-decimal">
            <li>[양식] 파일을 엑셀로 열거나, 엑셀에서 A·B·C 열에 머리글과 값을 입력합니다.</li>
            <li>[파일] › [다른 이름으로 저장] (또는 F12)</li>
            <li>파일 형식에서 <b>CSV UTF-8(쉼표로 분리)(*.csv)</b> 를 고르고 저장합니다.</li>
            <li>저장한 .csv 파일을 [.dat 업로드] 로 올립니다. (확장자를 .dat 로 바꿔도 됩니다)</li>
          </ol>
          <p class="mt-1 text-xs text-gray-400">
            "일부 기능이 손실될 수 있습니다" 경고가 나오면 [예]를 누르면 됩니다. 시트가 여러 개면 지금 보고 있는 시트만 저장됩니다.
            [CSV(쉼표로 분리)] (UTF-8 아님) 로 저장한 파일도 올릴 수 있습니다.
          </p>
        </section>

        <section>
          <h3 class="guide-h">3. 등록 규칙</h3>
          <ul class="guide-list">
            <li>파일에 오류가 <b>하나라도 있으면 아무것도 등록하지 않고</b>, 오류 행 번호와 이유를 보여 줍니다.</li>
            <li>이미 있는 업무코드·파라메터유형은 파일의 값으로 <b>바뀝니다</b>. (삭제했던 값은 되살아남)</li>
            <li>같은 파일 안에 같은 업무코드·파라메터유형이 두 번 있으면 오류입니다.</li>
            <li>값이 모든 업무코드에서 같아도 업무코드마다 1줄씩 넣어야 실행 블록에 값이 채워집니다.</li>
          </ul>
        </section>
      </div>
      <footer class="flex justify-end gap-2 border-t border-gray-600 px-4 py-3">
        <button class="btn" on:click={downloadTemplate}>양식 받기</button>
        <button class="btn" on:click={() => { showGuide = false; importInput.click(); }}>파일 올리기</button>
        <button class="btn-primary h-8 !py-0 text-sm" on:click={() => (showGuide = false)}>닫기</button>
      </footer>
    </div>
  </div>
{/if}

<!-- 등록/수정 팝업 -->
{#if formKind}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" on:click|self={closeForm}>
    <form class="w-full max-w-lg rounded-lg border border-gray-600 bg-gray-800 text-gray-100 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="exec-form-title" novalidate on:submit|preventDefault={saveForm}>
      <header class="flex items-center justify-between border-b border-gray-600 px-4 py-3">
        <h2 id="exec-form-title" class="font-semibold">
          {LABELS[formKind]} {(formKind === "value" ? original : form.id) ? "수정" : "등록"}
          {#if formKind === "param" && selectedScript}<span class="ml-1 text-sm font-normal text-gray-400">({selectedScript.shell_nm})</span>{/if}
        </h2>
        <button type="button" class="px-2 text-xl leading-none text-gray-400 hover:text-white" on:click={closeForm} aria-label="닫기">×</button>
      </header>

      <div class="space-y-3 px-4 py-4">
        {#if formError}<p class="rounded border border-red-500 bg-red-950/40 px-3 py-2 text-sm text-red-200" role="alert">{formError}</p>{/if}

        {#if formKind === "script"}
          <label class="field"><span>스크립트명 <b>*</b></span>
            <input class="inp font-mono" class:invalid={fieldError.shell_nm} bind:this={firstInput} bind:value={form.shell_nm} maxlength="100" placeholder="collect_source.sh" on:input={() => edited("shell_nm")} on:blur={() => blurred("shell_nm")} />
            {#if fieldError.shell_nm}<span class="err">{fieldError.shell_nm}</span>{/if}
          </label>
          <label class="field"><span>실행경로 <b>*</b></span>
            <input class="inp font-mono" class:invalid={fieldError.path} bind:value={form.path} maxlength="500" placeholder="/dawin_itc/server/script/code-anal/" on:input={() => edited("path")} on:blur={() => blurred("path")} />
            {#if fieldError.path}<span class="err">{fieldError.path}</span>{/if}
          </label>
          <label class="field"><span>사용여부 <b>*</b></span>
            <select class="inp w-28" bind:value={form.use_yn} on:change={() => edited("use_yn")}><option value="Y">Y (사용)</option><option value="N">N (미사용)</option></select>
            {#if fieldError.use_yn}<span class="err">{fieldError.use_yn}</span>{/if}
          </label>
          <label class="field"><span>설명 <b>*</b></span>
            <textarea class="inp h-24 py-1.5" class:invalid={fieldError.script_desc} bind:value={form.script_desc} maxlength="1000" on:input={() => edited("script_desc")} on:blur={() => blurred("script_desc")}></textarea>
            {#if fieldError.script_desc}<span class="err">{fieldError.script_desc}</span>{/if}
          </label>
        {:else if formKind === "param"}
          <label class="field"><span>파라메터유형 <b>*</b></span>
            <input class="inp font-mono" class:invalid={fieldError.type} bind:this={firstInput} bind:value={form.type} maxlength="50" placeholder="path 또는 $bizDiv" list="exec-param-types" on:input={() => edited("type")} on:blur={() => blurred("type")} />
            <datalist id="exec-param-types">{#each options.types as type}<option value={type}></option>{/each}</datalist>
            {#if fieldError.type}<span class="err">{fieldError.type}</span>
            {:else if expandParent(form.type)}<span class="text-xs text-amber-200">공통코드 부모코드 '{expandParent(form.type)}' 항목 수만큼 실행 블록이 만들어지고, 이 자리에 항목 코드가 들어갑니다.</span>{/if}
          </label>
          <div class="grid grid-cols-2 gap-3">
            <label class="field"><span>수정가능 <b>*</b></span>
              <select class="inp" class:invalid={fieldError.is_editable} bind:value={form.is_editable} on:change={() => { edited("is_editable"); blurred("is_editable"); }}><option value="N">N (고정)</option><option value="Y">Y (실행 화면에서 수정)</option></select>
              {#if fieldError.is_editable}<span class="err">{fieldError.is_editable}</span>{/if}
            </label>
            <label class="field"><span>순서 <b>*</b></span>
              <input class="inp" class:invalid={fieldError.sort_ord} type="number" min="1" max="999" bind:value={form.sort_ord} on:input={() => edited("sort_ord")} on:blur={() => blurred("sort_ord")} />
              {#if fieldError.sort_ord}<span class="err">{fieldError.sort_ord}</span>{/if}
            </label>
          </div>
          <p class="text-xs text-gray-400">실행할 때 순서대로 인자에 넣습니다. 값은 아래 [실행파라메터정보]에 업무코드별로 등록합니다.</p>
        {:else}
          <div class="grid grid-cols-2 gap-3">
            <label class="field"><span>업무코드 <b>*</b></span>
              <input class="inp uppercase" class:invalid={fieldError.biz_se_cd} bind:this={firstInput} bind:value={form.biz_se_cd} maxlength="50" list="exec-biz-codes" placeholder="TAA" on:input={() => edited("biz_se_cd")} on:blur={() => blurred("biz_se_cd")} />
              <datalist id="exec-biz-codes">{#each options.bizCodes as code}<option value={code.code_id}>{code.code_nm}</option>{/each}</datalist>
              {#if fieldError.biz_se_cd}<span class="err">{fieldError.biz_se_cd}</span>{/if}
            </label>
            <label class="field"><span>파라메터유형 <b>*</b></span>
              <input class="inp font-mono" class:invalid={fieldError.param_type} bind:value={form.param_type} maxlength="50" list="exec-value-types" placeholder="path" on:input={() => edited("param_type")} on:blur={() => blurred("param_type")} />
              <datalist id="exec-value-types">{#each options.types as type}<option value={type}></option>{/each}</datalist>
              {#if fieldError.param_type}<span class="err">{fieldError.param_type}</span>{/if}
            </label>
          </div>
          <label class="field"><span>파라메터값 <b>*</b></span>
            <input class="inp font-mono" class:invalid={fieldError.param_value} bind:value={form.param_value} maxlength="500" placeholder="/home/asis-src/01_TAA" on:input={() => edited("param_value")} on:blur={() => blurred("param_value")} />
            {#if fieldError.param_value}<span class="err">{fieldError.param_value}</span>{/if}
          </label>
          <p class="text-xs text-gray-400">업무코드는 공통코드(bizDiv)에 등록된 코드만 쓸 수 있습니다. 값이 모든 업무코드에서 같더라도 업무코드마다 1건씩 등록해야 실행 블록에 값이 채워집니다.</p>
        {/if}
      </div>

      <footer class="flex justify-end gap-2 border-t border-gray-600 px-4 py-3">
        <button type="button" class="btn" on:click={closeForm} disabled={saving}>취소</button>
        <button type="submit" class="btn-primary h-8 !py-0 text-sm" disabled={saving}>{saving ? "저장 중..." : (formKind === "value" ? original : form.id) ? "수정" : "등록"}</button>
      </footer>
    </form>
  </div>
{/if}

<style>
  .panel {
    display: flex;
    min-height: 0;
    flex-direction: column;
    border: 1px solid #4b5563;
    border-radius: 0.5rem;
    background: #111827;
  }
  .panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    border-bottom: 1px solid #4b5563;
    background: #1f2937;
    padding: 0.4rem 0.75rem;
    border-radius: 0.5rem 0.5rem 0 0;
  }
  .panel-head h2 {
    font-size: 0.9rem;
    font-weight: 600;
  }
  .cnt {
    margin-left: 0.25rem;
    font-size: 0.75rem;
    font-weight: 400;
    color: #9ca3af;
  }
  .panel-body {
    min-height: 8rem;
    flex: 1;
    overflow: auto;
  }
  .tbl {
    width: 100%;
    table-layout: fixed;
    border-collapse: separate;
    border-spacing: 0;
    text-align: left;
    font-size: 0.85rem;
  }
  .tbl th {
    position: sticky;
    top: 0;
    z-index: 1;
    border-bottom: 1px solid #4b5563;
    background: #374151;
    padding: 0.45rem 0.6rem;
    white-space: nowrap;
  }
  .tbl td {
    border-top: 1px solid #374151;
    padding: 0.4rem 0.6rem;
    vertical-align: top;
  }
  .btn {
    height: 2rem;
    border: 1px solid #6b7280;
    border-radius: 0.375rem;
    background: #374151;
    padding: 0 0.75rem;
    font-size: 0.85rem;
  }
  .btn:hover:not(:disabled) {
    border-color: #38bdf8;
  }
  .btn:disabled,
  .btn-sm:disabled {
    opacity: 0.4;
  }
  .btn-sm {
    border: 1px solid #6b7280;
    border-radius: 0.25rem;
    background: #374151;
    padding: 0.05rem 0.5rem;
    font-size: 0.75rem;
  }
  .btn-sm:hover {
    border-color: #38bdf8;
  }
  .btn-del {
    border-color: #ef4444;
    background: rgb(127 29 29 / 0.4);
    color: #fecaca;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8rem;
    color: #d1d5db;
  }
  .field b {
    color: #f87171;
    font-weight: 400;
  }
  .inp {
    height: 2.25rem;
    border: 1px solid #6b7280;
    border-radius: 0.375rem;
    background: #374151;
    padding: 0 0.6rem;
    font-size: 0.875rem;
    color: #f3f4f6;
  }
  .inp:focus {
    border-color: #38bdf8;
    outline: none;
  }
  .inp.invalid {
    border-color: #f87171;
    background: rgb(127 29 29 / 0.25);
  }
  .err {
    font-size: 0.75rem;
    color: #fca5a5;
  }
  .guide-h {
    margin-bottom: 0.35rem;
    font-weight: 600;
    color: #7dd3fc;
  }
  .guide-list {
    list-style-position: outside;
    padding-left: 1.25rem;
  }
  .guide-list:not(.list-decimal) {
    list-style-type: disc;
  }
</style>
