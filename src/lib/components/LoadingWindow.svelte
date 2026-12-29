<script lang="ts">
  // 모든 화면에서 함께 쓰는 로딩창. 언제 뜨는지와 문구는 src/loading.js 에서 정합니다.
  import { isLoadingVisible, isSaving, LOADING_TEXT } from "../../loading";

  $: isBlocking = $isLoadingVisible || $isSaving;

  // 마우스는 아래의 막이 막아 주지만, 키보드로 저장 버튼을 다시 누르는 것은 여기서 막습니다.
  function blockButtonKeys(event: KeyboardEvent) {
    if (!$isSaving) return;
    const isOnButton = event.target instanceof HTMLButtonElement;
    const isButtonKey = event.key === "Enter" || (event.key === " " && isOnButton);
    if (!isButtonKey) return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<svelte:window on:keydown|capture={blockButtonKeys} />

{#if isBlocking}
  <div class="loading-cover" class:is-visible={$isLoadingVisible} class:is-saving={$isSaving} role="status" aria-live="polite">
    {#if $isLoadingVisible}
      <div class="loading-box">
        <span class="loading-circle"></span>
        {LOADING_TEXT}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* 조회 중: 팝업(50)보다 위. 상단 메뉴만 로딩창 위로 올려서, 오래 걸리면 다른 메뉴로 나갈 수 있게 함 */
  :global(body:has(.loading-cover:not(.is-saving)) .app-nav) { position: relative; z-index: 60; }
  .loading-cover { position: fixed; inset: 0; z-index: 55; display: flex; align-items: center; justify-content: center; cursor: wait; }
  /* 저장 중: 상단 메뉴까지 모두 막음 */
  .loading-cover.is-saving { z-index: 100; }
  .loading-cover.is-visible { background: rgb(0 0 0 / 0.4); }
  .loading-box { display: flex; align-items: center; gap: 12px; padding: 16px 24px; border-radius: 16px; background: rgb(var(--c-soft)); color: rgb(var(--c-ink)); font-size: var(--f-body); }
  .loading-circle { width: 20px; height: 20px; border: 2px solid rgb(var(--c-strong)); border-top-color: rgb(var(--c-blue)); border-radius: 50%; animation: loading-turn 1s linear infinite; }
  @keyframes loading-turn { to { transform: rotate(360deg); } }
</style>
