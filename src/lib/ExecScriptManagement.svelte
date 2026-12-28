<script lang="ts">
  // =============================================================
  // 스크립트 실행 관리 — exec_script_info / exec_script_params / exec_params_value CRUD
  //   위 왼쪽: 실행명령어(스크립트)  위 오른쪽: 선택한 스크립트의 파라메터  아래: 실행파라메터정보(값)
  //   검증 규칙: ./execScriptRules.js (서버와 공용)
  // =============================================================
  import { onMount, tick } from "svelte";
  import { rooturl } from "../aqtstore";
  import { validateScript, validateParam, validateValue, expandParent, isSecret } from "./execScriptRules.js";
  import "./components/batchChain.css";
  import "./components/execScript.css";

  type Script = { id: number; shell_nm: string; path: string; use_yn: string; script_desc: string; param_cnt: number };
  type Param = { parent_id: number; id: number; type: string; is_editable: string; sort_ord: number };
  type Value = { id: number; script_id: number | null; shell_nm: string | null; biz_se_cd: string | null; param_type: string; param_value: string };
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
  let checkedValues = new Set<number>();

  let errorMessage = "";
  let infoMessage = "";
  let pending = 0;
  $: busy = pending > 0;

  // ---------- 등록/수정 팝업 (세 테이블 공용) ----------
  let formKind: Kind | null = null;
  let form: Record<string, any> = {};
  let touched: Record<string, boolean> = {};
  let submitted = false;
  let serverErrors: Record<string, string> = {};
  let formError = "";
  let saving = false;
  let firstInput: HTMLInputElement | HTMLSelectElement;

  $: check =
    formKind === "script" ? validateScript(form) : formKind === "param" ? validateParam(form) : formKind === "value" ? checkValue(form, options) : { errors: {} as Record<string, string> };

  // 값: 공통 규칙 + 업무코드를 넣었으면 공통코드(bizDiv)에 있어야 함 (서버도 같은 확인)
  function checkValue(input: Record<string, any>, opts: Options) {
    const result = validateValue(input);
    const biz = result.value.biz_se_cd;
    if (biz && !result.errors.biz_se_cd && opts.bizCodes.length && !opts.bizCodes.some((c) => c.code_id.toUpperCase() === biz)) {
      result.errors.biz_se_cd = `공통코드(bizDiv)에 없는 업무코드입니다: ${biz}`;
    }
    return result;
  }
  $: fieldError = Object.fromEntries(
    Object.keys(form).map((key) => [key, serverErrors[key] || (touched[key] || submitted ? (check.errors as Record<string, string>)[key] ?? "" : "")]),
  ) as Record<string, string>;

  const COMMON = "공통"; // 업무코드가 없는 값의 표시 이름
  const ALL_SCRIPTS = "모든 스크립트"; // 스크립트를 정하지 않은 값의 표시 이름
  $: allValuesChecked = values.length > 0 && values.every((v) => checkedValues.has(v.id));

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
    if (kind === "script") {
      form = row ? { id: row.id, shell_nm: row.shell_nm, path: row.path, use_yn: row.use_yn, script_desc: row.script_desc } : { id: null, shell_nm: "", path: "", use_yn: "Y", script_desc: "" };
    } else if (kind === "param") {
      const nextOrd = Math.max(0, ...params.map((p) => Number(p.sort_ord))) + 1;
      form = row ? { id: row.id, type: row.type, is_editable: row.is_editable, sort_ord: row.sort_ord } : { id: null, type: "", is_editable: "N", sort_ord: nextOrd };
    } else {
      form = row ? { id: row.id, script_id: row.script_id ?? "", biz_se_cd: row.biz_se_cd ?? "", param_type: row.param_type, param_value: row.param_value } : { id: null, script_id: "", biz_se_cd: valueBiz.trim() === COMMON ? "" : valueBiz.trim().toUpperCase(), param_type: valueType, param_value: "" };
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

  // 등록·수정 확인창에 보여 줄 내용
  function formSummary() {
    if (formKind === "script") return `스크립트명: ${form.shell_nm}\n실행경로: ${form.path}\n사용여부: ${form.use_yn}`;
    if (formKind === "param") return `스크립트: ${selectedScript?.shell_nm}\n파라메터유형: ${form.type}\n수정가능: ${form.is_editable}\n순서: ${form.sort_ord}`;
    const scriptName = scripts.find((s) => s.id === form.script_id)?.shell_nm;
    const shownValue = isSecret(form.param_type) ? "●●●●●●" : form.param_value;
    return `적용 스크립트: ${scriptName ?? ALL_SCRIPTS}\n업무코드: ${form.biz_se_cd || COMMON}\n파라메터유형: ${form.param_type}\n파라메터값: ${shownValue}`;
  }

  async function saveForm() {
    submitted = true;
    serverErrors = {};
    formError = "";
    if (Object.keys(check.errors).length) return;
    const question = form.id ? "아래 내용으로 수정할까요?" : "아래 내용을 등록할까요?";
    if (formKind && !confirm(`[${LABELS[formKind]}] ${question}\n\n${formSummary()}`)) return;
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
        await request("/values/save", jsonInit("POST", form));
        showInfo(`파라메터 값을 ${form.id ? "수정" : "등록"}했습니다.`);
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
    if (!confirm(`스크립트 '${script.shell_nm}' 을(를) 삭제할까요?\n이 스크립트의 파라메터 ${script.param_cnt}건과 전용 값도 함께 삭제됩니다.`)) return;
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
    const ids = values.filter((v) => checkedValues.has(v.id)).map((v) => v.id);
    if (!ids.length || !confirm(`선택한 파라메터 값 ${ids.length}건을 삭제할까요?`)) return;
    try {
      const result = await request<{ deleted: number }>("/values", jsonInit("DELETE", { ids }));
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
    checkedValues.has(v.id) ? checkedValues.delete(v.id) : checkedValues.add(v.id);
    checkedValues = checkedValues;
  }
  function toggleAllValues() {
    checkedValues = allValuesChecked ? new Set() : new Set(values.map((v) => v.id));
  }

  onMount(async () => {
    await Promise.all([loadScripts(), loadValues(), loadOptions()]);
  });
</script>

<section class="bc-page ex-page">
  <header class="ex-head">
    <h1 class="bc-title">스크립트 실행 관리</h1>
    <span
      class="ex-help"
      title="스크립트를 누르면 오른쪽에 파라메터가 나옵니다. 파라메터를 누르면 아래 값 목록이 그 유형으로 걸러집니다. 파라메터유형을 $bizDiv 처럼 $ 로 시작하면 공통코드(부모코드 bizDiv) 항목 수만큼 실행 블록이 만들어지고, 나머지 값은 블록의 코드(업무코드)로 아래 값 목록에서 찾고, 없으면 공통 값을 씁니다. 특정 스크립트에서만 쓰는 값은 등록할 때 적용 스크립트를 고르세요. 전용 값이 있으면 먼저 씁니다."
    >ⓘ 사용법</span>
  </header>

  {#if errorMessage}
    <p class="ex-alert is-error" role="alert">{errorMessage}</p>
  {:else if infoMessage}
    <p class="ex-alert is-info" role="status">{infoMessage}</p>
  {/if}

  <div class="ex-grid">
    <!-- 1. 실행명령어 -->
    <div class="ex-panel">
      <div class="ex-panel-head">
        <h2>1. 실행명령어 <span class="ex-count">{scripts.length}건</span></h2>
        <button class="ex-btn" on:click={() => openForm("script")}>등록</button>
      </div>
      <div class="ex-panel-body">
        <table class="ex-table">
          <colgroup><col style="width:3rem" /><col style="width:21%" /><col /><col style="width:3.75rem" /><col style="width:18%" /><col style="width:4.75rem" /><col style="width:8rem" /></colgroup>
          <thead><tr><th>ID</th><th>스크립트명</th><th>실행경로</th><th>사용</th><th>설명</th><th>파라메터</th><th></th></tr></thead>
          <tbody>
            {#each scripts as script (script.id)}
              <tr class="is-link" class:is-selected={selectedScript?.id === script.id} on:click={() => selectScript(script)}>
                <td class="is-dim">{script.id}</td>
                <td class="is-mono is-strong">{script.shell_nm}</td>
                <td class="is-mono">{script.path}</td>
                <td><span class="ex-yn" class:is-yes={script.use_yn === "Y"}>{script.use_yn}</span></td>
                <td>{script.script_desc}</td>
                <td class="text-center">{script.param_cnt}</td>
                <td class="is-actions">
                  <button class="ex-btn is-small" on:click|stopPropagation={() => openForm("script", script)}>수정</button>
                  <button class="ex-btn is-small is-danger" on:click|stopPropagation={() => removeScript(script)}>삭제</button>
                </td>
              </tr>
            {:else}
              <tr><td colspan="7" class="ex-none">등록된 스크립트가 없습니다.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>

    <!-- 2. 명령어 파라메터 -->
    <div class="ex-panel">
      <div class="ex-panel-head">
        <h2>2. 명령어 파라메터 {#if selectedScript}<span class="ex-count is-mono">{selectedScript.shell_nm} · {params.length}건</span>{/if}</h2>
        <button class="ex-btn" on:click={() => openForm("param")} disabled={!selectedScript}>등록</button>
      </div>
      <div class="ex-panel-body">
        {#if !selectedScript}
          <p class="ex-none">왼쪽에서 스크립트를 선택해 주세요.</p>
        {:else}
          <table class="ex-table">
            <colgroup><col style="width:3.5rem" /><col /><col style="width:5rem" /><col style="width:7.5rem" /></colgroup>
            <thead><tr><th>순서</th><th>파라메터유형</th><th>수정가능</th><th></th></tr></thead>
            <tbody>
              {#each params as param (param.id)}
                {@const parent = expandParent(param.type)}
                <tr class:is-link={!parent} class:is-selected={!parent && valueType === param.type} on:click={() => selectParam(param)}>
                  <td class="text-center">{param.sort_ord}</td>
                  <td class="is-mono is-strong">
                    {param.type}
                    {#if parent}<span class="ex-badge" title="공통코드 부모코드 {parent} 목록으로 실행 블록을 만듭니다">공통코드 {parent}</span>{/if}
                  </td>
                  <td class="text-center"><span class="ex-yn" class:is-yes={param.is_editable === "Y"}>{param.is_editable}</span></td>
                  <td class="is-actions">
                    <button class="ex-btn is-small" on:click|stopPropagation={() => openForm("param", param)}>수정</button>
                    <button class="ex-btn is-small is-danger" on:click|stopPropagation={() => removeParam(param)}>삭제</button>
                  </td>
                </tr>
              {:else}
                <tr><td colspan="4" class="ex-none">등록된 파라메터가 없습니다.</td></tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </div>

    <!-- 3. 실행파라메터정보 -->
    <div class="ex-panel is-full">
      <div class="ex-panel-head">
        <h2>3. 실행파라메터정보 <span class="ex-count">{values.length}건</span></h2>
        <div class="ex-tools">
          <select class="ex-input is-type" bind:value={valueType} on:change={loadValues} aria-label="파라메터유형">
            <option value="">파라메터유형 전체</option>
            {#each options.types as type}<option value={type}>{type}</option>{/each}
          </select>
          <input class="ex-input is-biz uppercase" placeholder="업무코드 / 공통" bind:value={valueBiz} on:keydown={(e) => e.key === "Enter" && loadValues()} aria-label="업무코드" />
          <button class="ex-btn is-primary" on:click={loadValues}>조회</button>
          <button class="ex-btn is-danger" on:click={removeValues} disabled={!checkedValues.size}>선택 삭제{checkedValues.size ? ` (${checkedValues.size})` : ""}</button>
          <button class="ex-btn" on:click={() => openForm("value")}>등록</button>
          <span class="ex-gap"></span>
          <button class="ex-btn" on:click={downloadTemplate} title="BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE 형식의 예시 파일">양식</button>
          <button class="ex-btn" on:click={() => importInput.click()} title="CSV 형식 .dat 파일로 여러 건 등록 (같은 업무코드·파라메터유형은 값을 덮어씀)">.dat 업로드</button>
          <button class="ex-btn is-soft" on:click={() => (showGuide = true)}>ⓘ 업로드 안내</button>
          <input bind:this={importInput} class="hidden" type="file" accept=".dat,.csv,text/csv,text/plain" on:change={importValues} />
        </div>
      </div>
      <div class="ex-panel-body">
        <table class="ex-table">
          <colgroup><col style="width:2.75rem" /><col style="width:12rem" /><col style="width:9rem" /><col style="width:12rem" /><col /><col style="width:4.5rem" /></colgroup>
          <thead>
            <tr>
              <th class="text-center"><input type="checkbox" checked={allValuesChecked} disabled={!values.length} on:change={toggleAllValues} aria-label="전체 선택" /></th>
              <th>적용 스크립트</th><th>업무코드</th><th>파라메터유형</th><th>파라메터값</th><th></th>
            </tr>
          </thead>
          <tbody>
            {#each values as value (value.id)}
              {@const checked = checkedValues.has(value.id)}
              <tr class:is-selected={checked}>
                <td class="text-center"><input type="checkbox" {checked} on:change={() => toggleValue(value)} aria-label="{value.shell_nm ?? ALL_SCRIPTS} {value.biz_se_cd ?? COMMON} {value.param_type} 선택" /></td>
                <td>{#if value.script_id}<span class="ex-badge is-only">{value.shell_nm} 전용</span>{:else}<span class="is-dim">{ALL_SCRIPTS}</span>{/if}</td>
                <td class="is-strong">{#if value.biz_se_cd}{value.biz_se_cd}{:else if value.script_id}<span class="is-dim">모든 업무</span>{:else}<span class="ex-badge is-common">{COMMON}</span>{/if}</td>
                <td class="is-mono">{value.param_type}</td>
                <td class="is-mono is-value">{value.param_value}</td>
                <td class="is-actions"><button class="ex-btn is-small" on:click={() => openForm("value", value)}>수정</button></td>
              </tr>
            {:else}
              <tr><td colspan="6" class="ex-none">조회된 파라메터 값이 없습니다.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- .dat 업로드 안내 -->
  {#if showGuide}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pop-overlay" on:click|self={() => (showGuide = false)}>
      <div class="pop is-mid" role="dialog" aria-modal="true" aria-labelledby="guide-title">
        <header>
          <h2 id="guide-title">실행파라메터정보 .dat 업로드 안내</h2>
          <button class="pop-close" on:click={() => (showGuide = false)} aria-label="닫기">×</button>
        </header>
        <div class="pop-body ex-guide">
          <section>
            <h3>1. 파일 형식</h3>
            <ul>
              <li>쉼표(,)로 구분한 텍스트 파일 (확장자 .dat 또는 .csv), 문자 인코딩 <b>UTF-8</b></li>
              <li>첫 줄은 반드시 아래 머리글, 둘째 줄부터 1줄에 값 1건</li>
            </ul>
            <pre class="ex-output">BIZ_SE_CD,PARAM_TYPE,PARAM_VALUE
TAA,path,/home/asis-src/01_TAA
TAB,path,/home/asis-src/02_TAB
,src_svr,src_server</pre>
            <ul class="mt-2">
              <li><b>BIZ_SE_CD</b> 업무코드 — 비우면 모든 업무 <b>공통</b> 값. 넣을 때는 공통코드(bizDiv)에 등록된 코드만 ({options.bizCodes.map((c) => c.code_id).join(", ") || "-"})</li>
              <li><b>PARAM_TYPE</b> 파라메터유형 — 영문·숫자·_ ($ 로 시작하는 유형은 등록하지 않음)</li>
              <li><b>PARAM_VALUE</b> 파라메터값 — 쉼표가 들어가면 "..." 로 감싸기 (예: <span class="font-mono">"/a,b"</span>)</li>
            </ul>
            <p class="ex-note">[양식] 버튼을 누르면 업무코드 × 파라메터유형이 채워진 양식 파일을 받을 수 있습니다.</p>
          </section>

          <section>
            <h3>2. 엑셀에서 만들 때</h3>
            <p class="ex-warn">엑셀 파일(.xlsx / .xls)은 그대로 올릴 수 없습니다. CSV 로 저장한 파일을 올려 주세요.</p>
            <ol class="list-decimal">
              <li>[양식] 파일을 엑셀로 열거나, 엑셀에서 A·B·C 열에 머리글과 값을 입력합니다.</li>
              <li>[파일] › [다른 이름으로 저장] (또는 F12)</li>
              <li>파일 형식에서 <b>CSV UTF-8(쉼표로 분리)(*.csv)</b> 를 고르고 저장합니다.</li>
              <li>저장한 .csv 파일을 [.dat 업로드] 로 올립니다. (확장자를 .dat 로 바꿔도 됩니다)</li>
            </ol>
            <p class="ex-note">
              "일부 기능이 손실될 수 있습니다" 경고가 나오면 [예]를 누르면 됩니다. 시트가 여러 개면 지금 보고 있는 시트만 저장됩니다.
              [CSV(쉼표로 분리)] (UTF-8 아님) 로 저장한 파일도 올릴 수 있습니다.
            </p>
          </section>

          <section>
            <h3>3. 등록 규칙</h3>
            <ul>
              <li>파일에 오류가 <b>하나라도 있으면 아무것도 등록하지 않고</b>, 오류 행 번호와 이유를 보여 줍니다.</li>
              <li>이미 있는 업무코드·파라메터유형은 파일의 값으로 <b>바뀝니다</b>. (삭제했던 값은 되살아남)</li>
              <li>파일로 올린 값은 <b>모든 스크립트</b>에서 쓰입니다. 한 스크립트에서만 쓸 값은 [등록] 버튼으로 넣어 주세요.</li>
              <li>같은 파일 안에 같은 업무코드·파라메터유형이 두 번 있으면 오류입니다.</li>
              <li>값이 모든 업무코드에서 같으면 업무코드를 비우고 1줄만 넣으면 됩니다. (업무별 값이 따로 있으면 그 값을 먼저 씀)</li>
            </ul>
          </section>
        </div>
        <footer>
          <button class="pop-btn" on:click={downloadTemplate}>양식 받기</button>
          <button class="pop-btn" on:click={() => { showGuide = false; importInput.click(); }}>파일 올리기</button>
          <button class="pop-btn is-primary" on:click={() => (showGuide = false)}>닫기</button>
        </footer>
      </div>
    </div>
  {/if}

  <!-- 등록/수정 팝업 -->
  {#if formKind}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pop-overlay" on:click|self={closeForm}>
      <form class="pop" role="dialog" aria-modal="true" aria-labelledby="exec-form-title" novalidate on:submit|preventDefault={saveForm}>
        <header>
          <h2 id="exec-form-title">
            {LABELS[formKind]} {form.id ? "수정" : "등록"}
            {#if formKind === "param" && selectedScript}<small>({selectedScript.shell_nm})</small>{/if}
          </h2>
          <button type="button" class="pop-close" on:click={closeForm} aria-label="닫기">×</button>
        </header>

        <div class="pop-body">
          {#if formError}<p class="ex-alert is-error" role="alert">{formError}</p>{/if}

          {#if formKind === "script"}
            <label class="pop-field"><span>스크립트명 <b>*</b></span>
              <input class="ex-input is-mono" class:is-invalid={fieldError.shell_nm} bind:this={firstInput} bind:value={form.shell_nm} maxlength="100" placeholder="collect_source.sh" on:input={() => edited("shell_nm")} on:blur={() => blurred("shell_nm")} />
              {#if fieldError.shell_nm}<span class="ex-err">{fieldError.shell_nm}</span>{/if}
            </label>
            <label class="pop-field"><span>실행경로 <b>*</b></span>
              <input class="ex-input is-mono" class:is-invalid={fieldError.path} bind:value={form.path} maxlength="500" placeholder="/dawin_itc/server/script/code-anal/" on:input={() => edited("path")} on:blur={() => blurred("path")} />
              {#if fieldError.path}<span class="ex-err">{fieldError.path}</span>{/if}
            </label>
            <label class="pop-field"><span>사용여부 <b>*</b></span>
              <select class="ex-input" bind:value={form.use_yn} on:change={() => edited("use_yn")}><option value="Y">Y (사용)</option><option value="N">N (미사용)</option></select>
              {#if fieldError.use_yn}<span class="ex-err">{fieldError.use_yn}</span>{/if}
            </label>
            <label class="pop-field"><span>설명 <b>*</b></span>
              <textarea class="ex-input is-area" class:is-invalid={fieldError.script_desc} bind:value={form.script_desc} maxlength="1000" on:input={() => edited("script_desc")} on:blur={() => blurred("script_desc")}></textarea>
              {#if fieldError.script_desc}<span class="ex-err">{fieldError.script_desc}</span>{/if}
            </label>
          {:else if formKind === "param"}
            <label class="pop-field"><span>파라메터유형 <b>*</b></span>
              <input class="ex-input is-mono" class:is-invalid={fieldError.type} bind:this={firstInput} bind:value={form.type} maxlength="50" placeholder="path 또는 $bizDiv" list="exec-param-types" on:input={() => edited("type")} on:blur={() => blurred("type")} />
              <datalist id="exec-param-types">{#each options.types as type}<option value={type}></option>{/each}</datalist>
              {#if fieldError.type}<span class="ex-err">{fieldError.type}</span>
              {:else if expandParent(form.type)}<span class="ex-warn">공통코드 부모코드 '{expandParent(form.type)}' 항목 수만큼 실행 블록이 만들어지고, 이 자리에 항목 코드가 들어갑니다.</span>{/if}
            </label>
            <div class="pop-cols">
              <label class="pop-field"><span>수정가능 <b>*</b></span>
                <select class="ex-input" class:is-invalid={fieldError.is_editable} bind:value={form.is_editable} on:change={() => { edited("is_editable"); blurred("is_editable"); }}><option value="N">N (고정)</option><option value="Y">Y (실행 화면에서 수정)</option></select>
                {#if fieldError.is_editable}<span class="ex-err">{fieldError.is_editable}</span>{/if}
              </label>
              <label class="pop-field"><span>순서 <b>*</b></span>
                <input class="ex-input" class:is-invalid={fieldError.sort_ord} type="number" min="1" max="999" bind:value={form.sort_ord} on:input={() => edited("sort_ord")} on:blur={() => blurred("sort_ord")} />
                {#if fieldError.sort_ord}<span class="ex-err">{fieldError.sort_ord}</span>{/if}
              </label>
            </div>
            <p class="ex-note">실행할 때 순서대로 인자에 넣습니다. 값은 아래 [실행파라메터정보]에 업무코드별 또는 공통으로 등록합니다.</p>
          {:else}
            <label class="pop-field"><span>적용 스크립트</span>
              <select class="ex-input" class:is-invalid={fieldError.script_id} bind:this={firstInput} bind:value={form.script_id} on:change={() => edited("script_id")}>
                <option value="">{ALL_SCRIPTS}</option>
                {#each scripts as script (script.id)}<option value={script.id}>{script.shell_nm} 에서만 ({script.path})</option>{/each}
              </select>
              {#if fieldError.script_id}<span class="ex-err">{fieldError.script_id}</span>{/if}
            </label>
            <div class="pop-cols">
              <label class="pop-field"><span>업무코드</span>
                <input class="ex-input uppercase" class:is-invalid={fieldError.biz_se_cd} bind:value={form.biz_se_cd} maxlength="50" list="exec-biz-codes" placeholder="비우면 공통" on:input={() => edited("biz_se_cd")} on:blur={() => blurred("biz_se_cd")} />
                <datalist id="exec-biz-codes">{#each options.bizCodes as code}<option value={code.code_id}>{code.code_nm}</option>{/each}</datalist>
                {#if fieldError.biz_se_cd}<span class="ex-err">{fieldError.biz_se_cd}</span>{/if}
              </label>
              <label class="pop-field"><span>파라메터유형 <b>*</b></span>
                <input class="ex-input is-mono" class:is-invalid={fieldError.param_type} bind:value={form.param_type} maxlength="50" list="exec-value-types" placeholder="path" on:input={() => edited("param_type")} on:blur={() => blurred("param_type")} />
                <datalist id="exec-value-types">{#each options.types as type}<option value={type}></option>{/each}</datalist>
                {#if fieldError.param_type}<span class="ex-err">{fieldError.param_type}</span>{/if}
              </label>
            </div>
            <label class="pop-field"><span>파라메터값 <b>*</b></span>
              <input class="ex-input is-mono" class:is-invalid={fieldError.param_value} bind:value={form.param_value} maxlength="500" placeholder="/home/asis-src/01_TAA" on:input={() => edited("param_value")} on:blur={() => blurred("param_value")} />
              {#if fieldError.param_value}<span class="ex-err">{fieldError.param_value}</span>{/if}
            </label>
            <p class="ex-note">모든 업무에서 같은 값이면 업무코드를 비워 공통으로 1건만 등록하세요. 실행할 때 이 스크립트 전용 값, 업무별 값, 공통 값 순서로 찾습니다. 업무코드는 공통코드(bizDiv)에 등록된 코드만 쓸 수 있습니다.</p>
          {/if}
        </div>

        <footer>
          <button type="button" class="pop-btn" on:click={closeForm} disabled={saving}>취소</button>
          <button type="submit" class="pop-btn is-primary" disabled={saving}>{saving ? "저장 중..." : form.id ? "수정" : "등록"}</button>
        </footer>
      </form>
    </div>
  {/if}
  {#if busy}
    <div class="ex-overlay is-busy" role="status" aria-live="polite">
      <div class="ex-busy">
        <span class="animate-spin"></span>
        처리 중입니다...
      </div>
    </div>
  {/if}
</section>
