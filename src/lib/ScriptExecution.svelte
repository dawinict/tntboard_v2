<script lang="ts">
  // =============================================================
  // 스크립트 실행 — working/20261223/shell_execution화면설계.pdf
  //   실행명령 선택 → 실행 블록 표시 ($ 파라메터의 공통코드 항목 수만큼)
  //   [실행]: 블록 1개 실행 / [전체실행]: 체크한 블록을 순서대로 실행 (실패해도 다음 블록 계속)
  //   실행 결과는 팝업에 실시간 표시 (서버 Server-Sent Events)
  // =============================================================
  import { onDestroy, onMount } from "svelte";
  import { rooturl, userid } from "../aqtstore";
  import { validateArg } from "./execScriptRules.js";

  type Script = { id: number; shell_nm: string; path: string; script_desc: string };
  type BlockParam = { id: number; type: string; sortOrd: number; editable: boolean; expand: boolean; value: string; missing: boolean };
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
  let errorMessage = "";
  let loading = false;

  let runs: Run[] = [];
  let showRuns = false;
  let running = false;
  let streams: EventSource[] = [];

  const valueOf = (block: Block, param: BlockParam) => (param.editable ? edits[block.key]?.[param.id] ?? param.value : param.value);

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

  function executeAll() {
    const skipped = blocks.filter((b) => checked.has(b.key) && problems[b.key]?.length).length;
    if (!runnableChecked.length) return;
    const note = skipped ? `\n(값이 비어 있는 ${skipped}개 블록은 제외됩니다)` : "";
    if (!confirm(`${script?.shell_nm} 를 ${runnableChecked.length}개 블록에 순서대로 실행할까요?${note}`)) return;
    execute(runnableChecked);
  }

  const STATUS_TEXT = { WAIT: "대기", RUNNING: "실행 중", SUCCESS: "성공", FAIL: "실패" };
  const STATUS_CLASS = {
    WAIT: "bg-gray-600 text-gray-200",
    RUNNING: "bg-sky-700 text-white",
    SUCCESS: "bg-emerald-700 text-white",
    FAIL: "bg-red-700 text-white",
  };

  onMount(loadScripts);
  onDestroy(() => streams.forEach((s) => s.close()));
</script>

<section class="mx-auto flex h-[calc(100dvh-4.25rem)] w-[96%] max-w-5xl flex-col gap-2 py-2 text-gray-100">
  <!-- 조회조건: 실행명령 -->
  <div class="flex flex-none flex-wrap items-center gap-3 rounded-lg border border-gray-600 bg-gray-800 px-4 py-3">
    <label class="flex items-center gap-3 text-lg font-semibold">실행명령
      <select class="h-9 w-72 rounded-md border border-gray-500 bg-gray-700 px-2 text-base font-normal text-gray-100" bind:value={scriptId} on:change={loadBlocks}>
        {#if !scripts.length}<option value="">등록된 실행명령이 없습니다</option>{/if}
        {#each scripts as item}<option value={item.id}>{item.shell_nm}</option>{/each}
      </select>
    </label>
    {#if script}<span class="text-sm text-gray-400">{script.script_desc}</span>{/if}
    <div class="ml-auto flex items-center gap-2">
      {#if runs.length}<button class="btn" on:click={() => (showRuns = true)}>실행 결과 보기</button>{/if}
      <button class="btn-primary h-9 !py-0 text-sm" on:click={executeAll} disabled={running || !runnableChecked.length}>
        전체실행{runnableChecked.length ? ` (${runnableChecked.length})` : ""}
      </button>
    </div>
  </div>

  {#if errorMessage}
    <p class="flex-none rounded border border-red-500 bg-red-950/40 px-3 py-2 text-sm text-red-200" role="alert">{errorMessage}</p>
  {/if}

  {#if blocks.length > 1}
    <label class="flex flex-none items-center gap-2 px-1 text-sm text-gray-300">
      <input type="checkbox" class="h-4 w-4" checked={allChecked} on:change={toggleAll} /> 전체 선택 ({checked.size} / {blocks.length})
    </label>
  {/if}

  <!-- 실행부 -->
  <div class="min-h-0 flex-1 space-y-3 overflow-auto rounded-lg border border-gray-600 bg-gray-900 p-3">
    {#if loading}
      <p class="py-10 text-center text-gray-400">조회 중입니다.</p>
    {:else if script && !blocks.length}
      <p class="py-10 text-center text-gray-400">실행 블록이 없습니다. ($ 파라메터의 공통코드 항목이 없습니다)</p>
    {/if}
    {#each blocks as block (block.key)}
      {@const issues = problems[block.key] ?? []}
      <div class="flex items-stretch gap-3 rounded-lg border {checked.has(block.key) ? 'border-sky-600' : 'border-gray-600'} bg-gray-800 p-3">
        <label class="flex items-center px-1" title="전체실행 대상">
          <input type="checkbox" class="h-5 w-5" checked={checked.has(block.key)} on:change={() => toggle(block.key)} aria-label="{block.key} 블록 선택" />
        </label>
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="text-xs text-gray-400">
            Execute path : <span class="font-mono text-gray-200">{script?.path}</span><br />
            Execute script : <span class="font-mono text-gray-200">{script?.shell_nm}</span>
            {#if block.key !== "-"}<span class="ml-2 rounded bg-gray-700 px-1.5 text-gray-200">{block.key}{block.label && block.label !== block.key ? ` · ${block.label}` : ""}</span>{/if}
          </div>
          {#each block.params as param, i (param.id)}
            <label class="flex items-center gap-2 text-sm">
              <span class="w-36 shrink-0 text-gray-400">Param {i + 1} <span class="font-mono text-xs">({param.type})</span> :</span>
              {#if param.editable}
                <input
                  class="h-8 min-w-0 flex-1 rounded border bg-white px-2 font-mono text-gray-900 {validateArg(valueOf(block, param)).error ? 'border-red-500' : 'border-gray-400'}"
                  value={valueOf(block, param)}
                  maxlength="500"
                  on:input={(e) => setEdit(block, param, e.currentTarget.value)}
                />
              {:else}
                <input
                  class="h-8 min-w-0 flex-1 cursor-not-allowed rounded border px-2 font-mono {param.missing ? 'border-red-500 bg-red-950/40 text-red-200' : 'border-gray-500 bg-gray-500 text-gray-900'}"
                  value={param.missing ? "값 미등록" : param.value}
                  disabled
                />
              {/if}
            </label>
          {/each}
          {#if issues.length}<p class="text-xs text-red-300">실행할 수 없습니다: {issues.join(", ")} (관리자 › 스크립트 실행 관리에서 등록)</p>{/if}
        </div>
        <button
          class="w-24 shrink-0 rounded-md bg-blue-600 text-lg font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
          disabled={running || issues.length > 0}
          on:click={() => execute([block])}
        >실행</button>
      </div>
    {/each}
  </div>
</section>

<!-- 실행 결과 팝업 -->
{#if showRuns}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" on:click|self={() => (showRuns = false)}>
    <div class="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg border border-gray-600 bg-gray-800 text-gray-100 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="run-title">
      <header class="flex flex-none items-center justify-between border-b border-gray-600 px-4 py-3">
        <h2 id="run-title" class="font-semibold">
          실행 결과 · {script?.shell_nm}
          <span class="ml-2 text-sm font-normal text-gray-400">
            {runs.filter((r) => r.status === "SUCCESS").length} 성공 / {runs.filter((r) => r.status === "FAIL").length} 실패 / {runs.length} 건
            {#if running}· 실행 중…{/if}
          </span>
        </h2>
        <button class="px-2 text-xl leading-none text-gray-400 hover:text-white" on:click={() => (showRuns = false)} aria-label="닫기">×</button>
      </header>
      <div class="min-h-0 flex-1 space-y-3 overflow-auto p-4">
        {#each runs as run}
          <div class="rounded border border-gray-600">
            <div class="flex flex-wrap items-center gap-2 border-b border-gray-600 bg-gray-700/60 px-3 py-1.5 text-sm">
              <span class="rounded px-2 py-0.5 text-xs {STATUS_CLASS[run.status]}">{STATUS_TEXT[run.status]}</span>
              {#if run.blockKey !== "-"}<span class="font-semibold">{run.blockKey}</span>{/if}
              {#if run.exitCode !== null}<span class="text-xs text-gray-300">exit {run.exitCode}</span>{/if}
              {#if run.runId}<span class="text-xs text-gray-400">실행 ID {run.runId}</span>{/if}
              {#if run.command}<span class="w-full break-all font-mono text-xs text-gray-400">$ {run.command}</span>{/if}
            </div>
            {#if run.message}<p class="px-3 py-1.5 text-sm text-red-300">{run.message}</p>{/if}
            {#if run.output || run.status === "RUNNING"}
              <pre class="max-h-72 overflow-auto whitespace-pre-wrap break-all bg-black px-3 py-2 font-mono text-xs text-gray-100">{screenText(run.output)}{#if run.status === "RUNNING"}<span class="animate-pulse">▌</span>{/if}</pre>
            {/if}
          </div>
        {/each}
      </div>
      <footer class="flex flex-none justify-end border-t border-gray-600 px-4 py-3">
        <button class="btn" on:click={() => (showRuns = false)}>{running ? "닫기 (실행은 계속됨)" : "닫기"}</button>
      </footer>
    </div>
  </div>
{/if}

<style>
  .btn {
    height: 2.25rem;
    border: 1px solid #6b7280;
    border-radius: 0.375rem;
    background: #374151;
    padding: 0 0.75rem;
    font-size: 0.875rem;
  }
  .btn:hover {
    border-color: #38bdf8;
  }
</style>
