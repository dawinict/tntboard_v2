<script lang="ts">
  // =============================================================
  // BatchChainFilters.svelte — 배치체인 / 배치체인 파일흐름 화면의 조회조건 영역
  //   사용처: BatchChainLayout.svelte
  //   조건을 바꾸면 '조회' 버튼을 누르지 않아도 onSearch 를 불러 바로 조회합니다.
  // =============================================================
  import { onDestroy } from "svelte";
  import { CommonCodeSelect } from "./common";
  import { PAGE_SIZES, SEARCH_DELAY, USE_OPTIONS } from "./batchChain";
  import type { Conditions, Option } from "./batchChain";

  export let conditions: Conditions;
  export let sortOptions: Option[] = []; // 비우면 정렬 선택을 숨김
  export let searchLabel: string; // 검색칸 안내 문구
  export let onSearch: () => void;

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(searchTimer));

  function search() {
    clearTimeout(searchTimer); // 기다리던 자동 조회가 있으면 취소해 두 번 조회하지 않게 함
    onSearch();
  }

  // 글자마다 조회하면 서버가 바빠지므로, 입력을 멈춘 뒤에 조회 (Enter 는 바로)
  function searchSoon() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, SEARCH_DELAY);
  }

  function searchOnEnter(event: KeyboardEvent) {
    if (event.key === "Enter") search();
  }

  function setUseYn(useYn: string) {
    if (conditions.useYn === useYn) return;
    conditions.useYn = useYn;
    search();
  }

  // CommonCodeSelect 는 바뀐 것을 따로 알려주지 않아, 이전 값과 비교해 바뀌었을 때만 조회
  let lastBizCd = conditions.bizCd;
  $: if (conditions.bizCd !== lastBizCd) {
    lastBizCd = conditions.bizCd;
    search();
  }
</script>

<div class="bc-filters">
  <CommonCodeSelect parentCd="bizDiv" bind:value={conditions.bizCd} placeholder="업무코드 전체" className="bc-select" />
  <input
    class="bc-search"
    type="search"
    placeholder={searchLabel}
    aria-label={searchLabel}
    maxlength="50"
    bind:value={conditions.keyword}
    on:input={searchSoon}
    on:keydown={searchOnEnter}
  />
  <div class="bc-seg" role="group" aria-label="사용여부">
    {#each USE_OPTIONS as option}
      <button type="button" aria-pressed={conditions.useYn === option.value} on:click={() => setUseYn(option.value)}>{option.label}</button>
    {/each}
  </div>
  {#if sortOptions.length}
    <select class="bc-select" aria-label="정렬" bind:value={conditions.sortValue} on:change={search}>
      {#each sortOptions as option}
        <option value={option.value}>{option.label}</option>
      {/each}
    </select>
  {/if}
  <select class="bc-select" aria-label="페이지당 건수" bind:value={conditions.size} on:change={search}>
    {#each PAGE_SIZES as pageSize}
      <option value={pageSize}>{pageSize}개씩</option>
    {/each}
  </select>
  <button type="button" class="bc-submit" on:click={search}>조회</button>
</div>
