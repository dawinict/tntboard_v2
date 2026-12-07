<script lang="ts">
  import { onMount } from "svelte";
  import {
    getCommonCodes,
    type CommonCode,
    type CommonCodeOptionField,
  } from "./commonCodeService";

  export let parentCd: string;
  export let value = "";
  export let placeholder = "선택";
  export let disabled = false;
  export let required = false;
  export let includeCodeId = true;
  export let filterField: CommonCodeOptionField | null = null;
  export let filterValue = "";
  export let requireFilterValue = false;
  export let className = "";
  export let optionClassName = "";

  let codes: CommonCode[] = [];
  let loading = true;
  let errorMessage = "";

  $: options = codes.filter((code) => {
    if (code.parent_cd !== parentCd || code.use_yn !== "Y") return false;
    if (filterField && requireFilterValue && !filterValue) return false;
    return !filterField || code[filterField] === filterValue;
  });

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

  onMount(loadCodes);
</script>

<select
  class={className}
  bind:value
  {disabled}
  {required}
  aria-busy={loading}
  on:focus={() => {
    if (errorMessage) loadCodes();
  }}
>
  <option class={optionClassName} value="">{loading ? "공통 코드 조회 중..." : placeholder}</option>
  {#each options as code (`${code.parent_cd}:${code.code_id}`)}
    <option class={optionClassName} value={code.code_id}>
      {code.code_nm}{includeCodeId ? ` (${code.code_id})` : ""}
    </option>
  {/each}
</select>
{#if errorMessage}
  <span class="mt-1 block text-sm text-red-700" role="alert">{errorMessage}</span>
{/if}
