<script lang="ts">
  import CommonCodeSelect from "./CommonCodeSelect.svelte";
  import type { CommonCodeOptionField } from "./commonCodeService";

  export let parentCategory: string;
  export let childCategory: string;
  export let parentValue = "";
  export let childValue = "";
  export let parentLabel = "상위 코드";
  export let childLabel = "하위 코드";
  export let parentPlaceholder = "선택";
  export let childPlaceholder = "선택";
  export let linkField: CommonCodeOptionField = "option_value1";
  export let labelClassName = "block min-w-0 text-sm font-medium text-gray-100";
  export let selectClassName = "min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm text-gray-100 shadow-sm transition focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:cursor-not-allowed disabled:border-gray-700 disabled:bg-gray-800 disabled:text-gray-400";
  export let optionClassName = "bg-gray-700 text-gray-100";

  let previousParentValue = parentValue;

  $: if (parentValue !== previousParentValue) {
    previousParentValue = parentValue;
    childValue = "";
  }
</script>

<div class="grid min-w-0 gap-3 sm:grid-cols-2">
  <label class={labelClassName}>
    <span class="mb-1.5 block">{parentLabel}</span>
    <CommonCodeSelect
      parentCd={parentCategory}
      bind:value={parentValue}
      placeholder={parentPlaceholder}
      className={selectClassName}
      optionClassName={optionClassName}
    />
  </label>

  <label class={labelClassName}>
    <span class="mb-1.5 block">{childLabel}</span>
    <CommonCodeSelect
      parentCd={childCategory}
      bind:value={childValue}
      placeholder={childPlaceholder}
      filterField={linkField}
      filterValue={parentValue}
      requireFilterValue={true}
      disabled={!parentValue}
      className={selectClassName}
      optionClassName={optionClassName}
    />
  </label>
</div>
