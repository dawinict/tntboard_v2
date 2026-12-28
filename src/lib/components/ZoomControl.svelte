<script lang="ts">
  // =============================================================
  // ZoomControl.svelte — 화면 크기조절 버튼 (－ 100% ＋)
  //   사용처: App.svelte 의 다크·라이트 아이콘 옆 / 크기 단계와 저장: src/screenZoom.js / 디자인: theme.css 의 "화면 크기조절"
  //   가운데 숫자를 누르면 100% 로 돌아갑니다.
  // =============================================================
  import { moveZoom, resetZoom, screenZoom, ZOOM_STEPS } from "../../screenZoom";

  const smallestZoom = ZOOM_STEPS[0];
  const largestZoom = ZOOM_STEPS[ZOOM_STEPS.length - 1];
</script>

<div class="app-zoom" role="group" aria-label="화면 크기조절">
  <button type="button" aria-label="화면 작게" title="화면 작게" disabled={$screenZoom === smallestZoom} on:click={() => moveZoom(-1)}>－</button>
  <button type="button" class="app-zoom-value" aria-label={`현재 ${$screenZoom}%, 누르면 100%로`} title="100%로 되돌리기" on:click={resetZoom}>{$screenZoom}%</button>
  <button type="button" aria-label="화면 크게" title="화면 크게" disabled={$screenZoom === largestZoom} on:click={() => moveZoom(1)}>＋</button>
</div>
