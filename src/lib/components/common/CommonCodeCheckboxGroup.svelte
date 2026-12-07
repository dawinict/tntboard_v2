<script lang="ts">
  import { onMount } from "svelte";
  import { getCommonCodes, type CommonCode } from "./commonCodeService";

  export let parentCd: string;
  export let value: string[] = [];
  export let includeCodeId = true;

  let codes: CommonCode[] = [];
  let loading = true;
  let errorMessage = "";

  $: options = codes.filter(
    (code) => code.parent_cd === parentCd && code.use_yn === "Y",
  );

  async function loadCodes() {
    loading = true;
    errorMessage = "";
    try {
      codes = await getCommonCodes();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "공통 코드를 불러오지 못했습니다.";
    } finally {
      loading = false;
    }
  }

  function toggle(codeId: string, checked: boolean) {
    value = checked
      ? [...new Set([...value, codeId])]
      : value.filter((selectedCode) => selectedCode !== codeId);
  }

  onMount(loadCodes);
</script>

<div aria-busy={loading}>
  {#if loading}
    <span class="text-sm text-gray-500">공통 코드 조회 중...</span>
  {:else if !errorMessage && options.length === 0}
    <span class="text-sm text-gray-500">사용 가능한 공통 코드가 없습니다.</span>
  {:else}
    <div class="flex flex-wrap gap-x-5 gap-y-2">
      {#each options as code (`${code.parent_cd}:${code.code_id}`)}
        <label class="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={value.includes(code.code_id)}
            on:change={(event) => toggle(code.code_id, event.currentTarget.checked)}
          />
          {code.code_nm}{includeCodeId ? ` (${code.code_id})` : ""}
        </label>
      {/each}
    </div>
  {/if}
  {#if errorMessage}
    <span class="mt-1 block text-sm text-red-700" role="alert">{errorMessage}</span>
  {/if}
</div>
