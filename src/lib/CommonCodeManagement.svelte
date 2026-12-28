<script lang="ts">
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import { invalidateCommonCodes } from "./components/common";

  type CommonCode = {
    parent_cd: string;
    code_id: string;
    code_nm: string;
    sort_no: number;
    option_value1: string | null;
    option_value2: string | null;
    option_value3: string | null;
    use_yn: "Y" | "N";
    depth?: number;
  };

  const emptyCode = (parentCd = "mst"): CommonCode => ({
    parent_cd: parentCd,
    code_id: "",
    code_nm: "",
    sort_no: 0,
    option_value1: "",
    option_value2: "",
    option_value3: "",
    use_yn: "Y",
  });
  const optionFields: { label: string; key: "option_value1" | "option_value2" | "option_value3" }[] = [
    { label: "여유 필드 1", key: "option_value1" },
    { label: "여유 필드 2", key: "option_value2" },
    { label: "여유 필드 3", key: "option_value3" },
  ];

  let codes: CommonCode[] = [];
  let form = emptyCode();
  let selectedKey = "";
  let isEditing = false;
  let loading = false;
  let saving = false;
  let errorMessage = "";

  $: treeRows = flattenTree(codes);
  $: selectedCode = codes.find(
    (code) => `${code.parent_cd}:${code.code_id}` === selectedKey,
  );

  function flattenTree(items: CommonCode[]) {
    const rows: CommonCode[] = [];
    const appendChildren = (
      parentCd: string,
      depth: number,
      ancestors: Set<string>,
    ) => {
      items
        .filter((code) => code.parent_cd === parentCd)
        .sort(
          (left, right) =>
            left.sort_no - right.sort_no ||
            left.code_id.localeCompare(right.code_id),
        )
        .forEach((code) => {
          rows.push({ ...code, depth });
          if (!ancestors.has(code.code_id)) {
            appendChildren(
              code.code_id,
              depth + 1,
              new Set([...ancestors, code.code_id]),
            );
          }
        });
    };
    appendChildren("mst", 0, new Set());
    return rows;
  }

  async function loadCodes() {
    loading = true;
    errorMessage = "";
    try {
      const response = await fetch(`${$rooturl}/comcode`);
      if (!response.ok) throw new Error(`조회 실패 (${response.status})`);
      codes = await response.json();
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "공통 코드 조회 중 오류가 발생했습니다.";
    } finally {
      loading = false;
    }
  }

  function selectCode(code: CommonCode) {
    selectedKey = `${code.parent_cd}:${code.code_id}`;
    form = { ...code };
    isEditing = true;
    errorMessage = "";
  }

  function addRootCode() {
    selectedKey = "";
    form = emptyCode();
    isEditing = false;
    errorMessage = "";
  }

  function addChildCode() {
    if (!selectedCode) return;
    selectedKey = "";
    form = emptyCode(selectedCode.code_id);
    isEditing = false;
    errorMessage = "";
  }

  async function saveCode() {
    if (!form.code_id.trim() || !form.code_nm.trim()) {
      errorMessage = "코드 ID와 코드명은 필수 입력 항목입니다.";
      return;
    }
    saving = true;
    errorMessage = "";
    try {
      const response = await fetch(`${$rooturl}/comcode/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || `저장 실패 (${response.status})`);
      invalidateCommonCodes();
      await loadCodes();
      selectCode(form);
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "공통 코드 저장 중 오류가 발생했습니다.";
    } finally {
      saving = false;
    }
  }

  async function deleteCode() {
    if (!selectedCode) return;
    if (!confirm(`'${selectedCode.code_nm}' 코드를 삭제하시겠습니까? (소프트 삭제)`)) return;
    errorMessage = "";
    try {
      const response = await fetch(`${$rooturl}/comcode`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parent_cd: selectedCode.parent_cd,
          code_id: selectedCode.code_id,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || `삭제 실패 (${response.status})`);
      invalidateCommonCodes();
      selectedKey = "";
      form = emptyCode();
      isEditing = false;
      await loadCodes();
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "공통 코드 삭제 중 오류가 발생했습니다.";
    }
  }

  onMount(loadCodes);
</script>

<div class="fit-page mx-auto w-10/12 p-3">
  <section class="fit-card rounded-lg bg-gray-700">
    <header class="flex items-center justify-between border-b-2 border-gray-500 p-3">
      <h1 class="text-2xl tracking-tight text-yellow-100">공통 코드 관리</h1>
      <div class="flex gap-2">
        <button class="code-button" on:click={loadCodes} disabled={loading}>새로고침</button>
        <button class="code-button" on:click={addRootCode}>최상위 코드 추가</button>
        <button class="code-button" on:click={addChildCode} disabled={!selectedCode}>
          하위 코드 추가
        </button>
        <button class="code-button" on:click={deleteCode} disabled={!selectedCode}>
          삭제
        </button>
      </div>
    </header>

    {#if errorMessage}
      <p class="mx-3 mt-3 rounded bg-red-100 p-3 text-red-800" role="alert">{errorMessage}</p>
    {/if}

    <div class="fit-panes grid gap-4 p-3 lg:grid-cols-2">
      <section class="rounded bg-gray-100 p-3">
        <h2 class="mb-2 font-semibold text-gray-800">코드 계층</h2>
        {#if loading}
          <p class="p-3 text-gray-600">조회 중...</p>
        {:else if treeRows.length === 0}
          <p class="p-3 text-gray-600">등록된 공통 코드가 없습니다.</p>
        {:else}
          <ul class="space-y-1">
            {#each treeRows as code (code.code_id)}
              <li>
                <button
                  class="flex w-full items-center justify-between rounded px-3 py-2 text-left text-gray-800 hover:bg-blue-100 {selectedKey ===
                  `${code.parent_cd}:${code.code_id}`
                    ? 'bg-blue-200'
                    : ''}"
                  style={`padding-left: ${12 + (code.depth ?? 0) * 20}px`}
                  on:click={() => selectCode(code)}
                >
                  <span>
                    <span class="mr-2 text-gray-500">{code.code_id}</span>
                    {code.code_nm}
                  </span>
                  <span class="text-xs text-gray-500">
                    {code.use_yn === "Y" ? "사용" : "미사용"} · {code.sort_no}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <form
        class="space-y-3 rounded bg-gray-100 p-4 text-gray-800"
        on:submit|preventDefault={saveCode}
      >
        <h2 class="font-semibold">{isEditing ? "코드 수정" : "코드 등록"}</h2>

        <label class="block text-sm">
          부모 코드
          <input
            class="code-input bg-gray-200"
            value={form.parent_cd === "mst" ? "mst (최상위)" : form.parent_cd}
            readonly
          />
        </label>
        <label class="block text-sm">
          코드 ID <span class="text-red-600">*</span>
          <input
            class="code-input"
            bind:value={form.code_id}
            maxlength="50"
            required
            disabled={isEditing}
          />
        </label>
        <label class="block text-sm">
          코드명 <span class="text-red-600">*</span>
          <input class="code-input" bind:value={form.code_nm} maxlength="100" required />
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label class="block text-sm">
            정렬 순서
            <input class="code-input" type="number" bind:value={form.sort_no} step="1" />
          </label>
          <label class="block text-sm">
            사용 여부
            <select class="code-input" bind:value={form.use_yn}>
              <option value="Y">Y - 사용</option>
              <option value="N">N - 미사용</option>
            </select>
          </label>
        </div>
        {#each optionFields as option}
          <label class="block text-sm">
            {option.label}
            <input
              class="code-input"
              bind:value={form[option.key]}
              maxlength="255"
            />
          </label>
        {/each}

        <div class="flex justify-end gap-2 pt-2">
          <button class="code-button" type="button" on:click={addRootCode}>초기화</button>
          <button class="code-button" type="submit" disabled={saving}>
            {saving ? "저장 중..." : "저장"}
          </button>
        </div>
      </form>
    </div>
  </section>
</div>

<style>
  .code-button {
    border: 1px solid transparent;
    border-radius: 0.625rem;
    background: rgb(var(--c-button));
    padding: 0.5rem 0.75rem;
    color: rgb(var(--c-ink));
    font-size: var(--f-body);
    font-weight: 600;
  }

  .code-button:hover:not(:disabled) {
    background: rgb(var(--c-button-hover));
  }

  .code-button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .code-input {
    display: block;
    width: 100%;
    margin-top: 0.25rem;
    border: 1px solid transparent;
    border-radius: 0.625rem;
    background: rgb(var(--c-field));
    padding: 0.5rem 0.75rem;
    color: rgb(var(--c-ink));
  }
</style>
