<script lang="ts">
  // =============================================================
  // 스크립트 실행 — working/20261223/shell_execution화면설계.pdf
  //   실행명령 선택 → 실행 블록 표시 ($ 파라메터의 공통코드 항목 수만큼)
  //   [실행]: 블록 1개 실행 / [전체실행]: 체크한 블록을 순서대로 실행 (실패해도 다음 블록 계속)
  //   실행 결과는 팝업에 실시간 표시 (서버 Server-Sent Events)
  // =============================================================
  import { onDestroy, onMount } from "svelte";
  import { rooturl, userid } from "../aqtstore";
  import { isSecret, quoteArg, validateArg } from "./execScriptRules.js";
  import "./components/batchChain.css";
  import "./components/execScript.css";

  type Script = { id: number; shell_nm: string; path: string; script_desc: string; file: string };
  type BlockParam = { id: number; type: string; sortOrd: number; editable: boolean; expand: boolean; value: string; common: boolean; only: boolean; missing: boolean };
  type Block = { key: string; label: string; params: BlockParam[] };
  type Run = {
    blockKey: string;
    runId: number | null;
    command: string;
    status: "WAIT" | "RUNNING" | "SUCCESS" | "FAIL";
    exitCode: number | null;
    output: string;
    message: string;
  };

  let scripts: Script[] = [];
  let scriptId: number | "" = "";
  let script: Script | null = null;
  let blocks: Block[] = [];
  let edits: Record<string, Record<number, string>> = {}; // 블록 → 파라메터ID → 화면에서 고친 값
  let checked = new Set<string>();
  let opened = new Set<string>(); // '자세히'로 실행경로·파라메터를 펼친 블록
  let errorMessage = "";
  let loading = false;

  let runs: Run[] = [];
  let showRuns = false;
  let running = false;
  let streams: EventSource[] = [];

  // $: 로 두어야 값을 고칠 때마다 아래 problems 와 실행 버튼이 다시 계산됨
  let valueOf: (block: Block, param: BlockParam) => string;
  $: valueOf = (block, param) => (param.editable ? edits[block.key]?.[param.id] ?? param.value : param.value);

  // 블록별 실행 불가 사유 (값 미등록 · 수정값 오류)
  $: problems = Object.fromEntries(
    blocks.map((block) => {
      const list: string[] = [];
      for (const param of block.params) {
        if (param.editable) {
          const { error } = validateArg(valueOf(block, param), param.type);
          if (error) list.push(error);
        } else if (param.missing) {
          list.push(`${param.type} 값 미등록`);
        }
      }
      return [block.key, list];
    }),
  ) as Record<string, string[]>;
  $: runnableChecked = blocks.filter((b) => checked.has(b.key) && !problems[b.key]?.length);
  $: allChecked = blocks.length > 0 && blocks.every((b) => checked.has(b.key));

  // 블록별 실제 실행 명령어 조각. 순서·따옴표는 서버(execRunner.js)와 같고, 값이 없거나 쓸 수 없으면 text 가 빈 값
  $: commands = Object.fromEntries(
    blocks.map((block) => [
      block.key,
      block.params.map((param) => {
        const value = valueOf(block, param);
        const arg = param.editable ? validateArg(value, param.type) : { error: param.missing ? "값 없음" : "", value };
        if (arg.error) return { type: param.type, text: "", error: arg.value ? "값 오류" : "값 없음" };
        return { type: param.type, text: quoteArg(isSecret(param.type) ? "●●●●●●" : arg.value), error: "" };
      }),
    ]),
  );

  async function request<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${$rooturl}/execscript${url}`, init);
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? "요청에 실패했습니다.");
    return body as T;
  }

  async function loadScripts() {
    try {
      scripts = await request<Script[]>("/scripts?used=Y");
      if (!scriptId && scripts.length) {
        scriptId = scripts[0].id;
        await loadBlocks();
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "실행명령 목록 조회에 실패했습니다.";
    }
  }

  async function loadBlocks() {
    errorMessage = "";
    blocks = [];
    script = null;
    edits = {};
    checked = new Set();
    opened = new Set();
    if (!scriptId) return;
    loading = true;
    try {
      const data = await request<{ script: Script; blocks: Block[] }>(`/scripts/${scriptId}/blocks`);
      script = data.script;
      blocks = data.blocks;
      checked = new Set(blocks.map((b) => b.key));
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "실행 정보 조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  function setEdit(block: Block, param: BlockParam, value: string) {
    edits = { ...edits, [block.key]: { ...edits[block.key], [param.id]: value } };
  }

  function toggle(key: string) {
    checked.has(key) ? checked.delete(key) : checked.add(key);
    checked = checked;
  }
  function toggleDetail(key: string) {
    opened.has(key) ? opened.delete(key) : opened.add(key);
    opened = opened;
  }
  function toggleAll() {
    checked = allChecked ? new Set() : new Set(blocks.map((b) => b.key));
  }

  // \r 로 같은 줄을 덮어쓰는 진행률 출력을 터미널처럼 보여 줌
  function screenText(raw: string) {
    return raw
      .split("\n")
      .map((line) => {
        const text = line.endsWith("\r") ? line.slice(0, -1) : line;
        return text.slice(text.lastIndexOf("\r") + 1);
      })
      .join("\n");
  }

  function updateRun(index: number, patch: Partial<Run>) {
    runs[index] = { ...runs[index], ...patch };
    runs = runs;
  }

  /** 블록 1개 실행 → 끝날 때까지 기다림 */
  async function runOne(block: Block, index: number) {
    const values: Record<number, string> = {};
    for (const param of block.params) if (param.editable) values[param.id] = valueOf(block, param);
    updateRun(index, { status: "RUNNING" });
    try {
      const { runId, command } = await request<{ runId: number; command: string }>("/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scriptId: script?.id, blockKey: block.key, values, user: $userid }),
      });
      updateRun(index, { runId, command });
      await new Promise<void>((resolve) => {
        const source = new EventSource(`${$rooturl}/execscript/runs/${runId}/stream`);
        streams.push(source);
        source.addEventListener("out", (event) => {
          const { data } = JSON.parse((event as MessageEvent).data);
          updateRun(index, { output: runs[index].output + data });
        });
        source.addEventListener("end", (event) => {
          const { status, exitCode, message } = JSON.parse((event as MessageEvent).data);
          updateRun(index, { status, exitCode, message: message ?? "" });
          source.close();
          resolve();
        });
        source.onerror = () => {
          if (source.readyState === EventSource.CLOSED || runs[index].status === "RUNNING") {
            source.close();
            if (runs[index].status === "RUNNING") updateRun(index, { status: "FAIL", message: "실행 결과 연결이 끊겼습니다. 실행 이력에서 결과를 확인해 주세요." });
            resolve();
          }
        };
      });
    } catch (error) {
      updateRun(index, { status: "FAIL", message: error instanceof Error ? error.message : "실행에 실패했습니다." });
    }
  }

  async function execute(targets: Block[]) {
    if (!targets.length || running) return;
    runs = targets.map((b) => ({ blockKey: b.key, runId: null, command: "", status: "WAIT", exitCode: null, output: "", message: "" }));
    showRuns = true;
    running = true;
    try {
      for (let i = 0; i < targets.length; i += 1) await runOne(targets[i], i);
    } finally {
      running = false;
    }
  }

  // 화면에 보이는 실행 명령어와 같은 글 (비밀번호 같은 값은 가려져 있음)
  const commandText = (block: Block) => [script?.file, ...commands[block.key].map((arg) => arg.text)].join(" ");

  function executeOne(block: Block) {
    const name = block.key === "-" ? "" : ` (${block.key})`;
    if (!confirm(`${script?.shell_nm}${name} 을(를) 실행할까요?\n\n${commandText(block)}`)) return;
    execute([block]);
  }

  function executeAll() {
    const skipped = blocks.filter((b) => checked.has(b.key) && problems[b.key]?.length).length;
    if (!runnableChecked.length) return;
    const note = skipped ? `\n(값이 비어 있는 ${skipped}개 블록은 제외됩니다)` : "";
    if (!confirm(`${script?.shell_nm} 를 ${runnableChecked.length}개 블록에 순서대로 실행할까요?${note}`)) return;
    execute(runnableChecked);
  }

  const STATUS_TEXT = { WAIT: "대기", RUNNING: "실행 중", SUCCESS: "성공", FAIL: "실패" };
  const STATUS_CLASS = {
    WAIT: "",
    RUNNING: "is-running",
    SUCCESS: "is-success",
    FAIL: "is-fail",
  };

  onMount(loadScripts);
  onDestroy(() => streams.forEach((s) => s.close()));
</script>

<section class="bc-page ex-page is-compact">
  <!-- 조회조건: 실행명령 -->
  <div class="ex-command">
    <h1 class="bc-title">스크립트 실행</h1>
    <label>실행명령
      <select class="bc-select" bind:value={scriptId} on:change={loadBlocks}>
        {#if !scripts.length}<option value="">등록된 실행명령이 없습니다</option>{/if}
        {#each scripts as item}<option value={item.id}>{item.shell_nm}</option>{/each}
      </select>
    </label>
    {#if script}<span class="ex-desc">{script.script_desc}</span>{/if}
    <div class="ex-command-actions">
      {#if runs.length}<button class="ex-btn" on:click={() => (showRuns = true)}>실행 결과 보기</button>{/if}
      <button class="ex-btn is-primary" on:click={executeAll} disabled={running || !runnableChecked.length}>
        전체실행{runnableChecked.length ? ` (${runnableChecked.length})` : ""}
      </button>
    </div>
  </div>

  {#if errorMessage}<p class="ex-alert is-error" role="alert">{errorMessage}</p>{/if}

  {#if blocks.length > 1}
    <div class="ex-all">
      <label><input type="checkbox" checked={allChecked} on:change={toggleAll} /> 전체 선택 ({checked.size} / {blocks.length})</label>
      <span>실제 실행 명령어</span>
    </div>
  {/if}

  <!-- 실행부 -->
  <div class="ex-blocks">
    {#if loading}
      <p class="bc-empty">조회 중입니다.</p>
    {:else if script && !blocks.length}
      <p class="bc-empty">실행 블록이 없습니다. ($ 파라메터의 공통코드 항목이 없습니다)</p>
    {/if}
    {#each blocks as block (block.key)}
      {@const issues = problems[block.key] ?? []}
      <div class="ex-block" class:is-checked={checked.has(block.key)}>
        <label class="ex-block-check" title="전체실행 대상">
          <input type="checkbox" checked={checked.has(block.key)} on:change={() => toggle(block.key)} aria-label="{block.key} 블록 선택" />
        </label>
        <div class="ex-block-head">
          {#if block.key !== "-"}<strong class="ex-block-name">{block.key}{block.label && block.label !== block.key ? ` · ${block.label}` : ""}</strong>{/if}
          <button class="ex-btn is-small is-soft" on:click={() => toggleDetail(block.key)} aria-expanded={opened.has(block.key)} aria-controls="detail-{block.key}">
            {opened.has(block.key) ? "자세히 ▲" : "자세히 ▼"}
          </button>
        </div>
        <code class="ex-command-line" aria-label="실제 실행 명령어">{script?.file}{#each commands[block.key] as arg}{" "}{#if arg.error}<mark>[{arg.type} {arg.error}]</mark>{:else}{arg.text}{/if}{/each}</code>
        <button class="ex-btn is-primary is-run" disabled={running || issues.length > 0} title={issues.join(", ")} on:click={() => executeOne(block)}>실행</button>
        {#if opened.has(block.key)}
          <div class="ex-block-detail" id="detail-{block.key}">
            <p class="ex-block-path">
              <span>Execute path : <b>{script?.path}</b></span>
              <span>Execute script : <b>{script?.shell_nm}</b></span>
            </p>
            {#each block.params as param, i (param.id)}
              <!-- 칸 너비는 등록된 값 길이에 맞춤 (입력하는 동안 칸이 움직이지 않도록 고친 값은 쓰지 않음) -->
              <label class="ex-param" style="--len: {Math.max(param.value.length || 30, 14)}">
                <span>Param {i + 1} <small>({param.type}{param.only ? " · 전용" : param.common ? " · 공통" : ""})</small></span>
                {#if param.editable}
                  <input
                    class="ex-input is-mono"
                    class:is-invalid={validateArg(valueOf(block, param)).error}
                    value={valueOf(block, param)}
                    title={valueOf(block, param)}
                    maxlength="500"
                    on:input={(e) => setEdit(block, param, e.currentTarget.value)}
                  />
                {:else}
                  <input class="ex-input is-mono" class:is-invalid={param.missing} value={param.missing ? "값 미등록" : param.value} disabled />
                {/if}
              </label>
            {/each}
            {#if issues.length}<p class="ex-err">실행할 수 없습니다: {issues.join(", ")}{block.params.some((p) => !p.editable && p.missing) ? " (관리자 › 스크립트 실행 관리에서 등록)" : ""}</p>{/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  <!-- 실행 결과 팝업 -->
  {#if showRuns}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pop-overlay" on:click|self={() => (showRuns = false)}>
      <div class="pop is-wide" role="dialog" aria-modal="true" aria-labelledby="run-title">
        <header>
          <h2 id="run-title">
            실행 결과 · {script?.shell_nm}
            <small>
              {runs.filter((r) => r.status === "SUCCESS").length} 성공 / {runs.filter((r) => r.status === "FAIL").length} 실패 / {runs.length} 건
              {#if running}· 실행 중…{/if}
            </small>
          </h2>
          <button class="pop-close" on:click={() => (showRuns = false)} aria-label="닫기">×</button>
        </header>
        <div class="pop-body">
          {#each runs as run}
            <div class="ex-run">
              <div class="ex-run-head">
                <span class="ex-status {STATUS_CLASS[run.status]}">{STATUS_TEXT[run.status]}</span>
                {#if run.blockKey !== "-"}<strong>{run.blockKey}</strong>{/if}
                {#if run.exitCode !== null}<span>exit {run.exitCode}</span>{/if}
                {#if run.runId}<span>실행 ID {run.runId}</span>{/if}
                {#if run.command}<code>$ {run.command}</code>{/if}
              </div>
              {#if run.message}<p class="ex-err">{run.message}</p>{/if}
              {#if run.output || run.status === "RUNNING"}
                <pre class="ex-output">{screenText(run.output)}{#if run.status === "RUNNING"}<span class="animate-pulse">▌</span>{/if}</pre>
              {/if}
            </div>
          {/each}
        </div>
        <footer>
          <button class="pop-btn" on:click={() => (showRuns = false)}>{running ? "닫기 (실행은 계속됨)" : "닫기"}</button>
        </footer>
      </div>
    </div>
  {/if}
</section>
