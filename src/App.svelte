<script lang="ts">
  import DependencyTrace from "./lib/DependencyTrace.svelte";
  import Login from "./lib/Login.svelte";
  import BatchJobManagement from "./lib/BatchJobManagement.svelte";
  import TopMenu from "./lib/components/TopMenu.svelte";
  import MobileMenu from "./lib/components/MobileMenu.svelte";
  import { homePage, menus, sourceTracePage } from "./menus"; // 메뉴 추가·변경은 menus.ts 에서
  import type { MenuPage } from "./menus";
  import { isLogged, t } from "./aqtstore";
  import { theme, toggleTheme } from "./theme";
  import ZoomControl from "./lib/components/ZoomControl.svelte";
  import LoadingWindow from "./lib/components/LoadingWindow.svelte";
  import { forgetOldScreenRequests } from "./loading";
  import { setScreenName } from "./requestInfo";
  import { onMount } from "svelte";

  let currentPage: MenuPage = homePage;
  let sourceTraceRequest: { deptSeCd: string; bizSeCd: string; jobId: string } | null = null;

  // 관리자 메뉴는 관리자에게만 보여줍니다.
  $: visibleMenus = menus.filter((menu) => !menu.adminOnly || $isLogged === 1);

  // 서비스 로그에 어느 화면에서 보낸 요청인지 남깁니다.
  $: setScreenName($isLogged === null ? "로그인" : currentPage.label);

  function selectPage(page: MenuPage) {
    if (page !== currentPage) forgetOldScreenRequests();
    currentPage = page;
  }

  function getToDate() {
    var today = new Date();

    var year = today.getFullYear();
    var month = ("0" + (today.getMonth() + 1)).slice(-2);
    var day = ("0" + today.getDate()).slice(-2);

    return year + "-" + month + "-" + day;
  }

  let today = "";
  onMount(async () => {
    today = getToDate();
  });
</script>

<LoadingWindow />

<!-- {#if !$isLogged} -->
{#if $isLogged === null}
  <div class="login-page"><Login></Login></div>
{:else}
  <div class="app-shell">
    <nav class="app-nav">
      <div class="app-nav-inner">
        <button type="button" class="app-logo" title="홈으로 가기" on:click={() => selectPage(homePage)}>T&T Board</button>
        <TopMenu menus={visibleMenus} {currentPage} onSelect={selectPage} />
        <span class="app-date">{$t.com.nowDate} {today}</span>
        <ZoomControl />
        <button
          type="button"
          class="app-theme"
          aria-label={$theme === "dark" ? "라이트 모드로 바꾸기" : "다크 모드로 바꾸기"}
          title={$theme === "dark" ? "라이트 모드로 바꾸기" : "다크 모드로 바꾸기"}
          on:click={toggleTheme}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            {#if $theme === "dark"}
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            {:else}
              <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            {/if}
          </svg>
        </button>
        <MobileMenu menus={visibleMenus} {currentPage} onSelect={selectPage} />
      </div>
    </nav>
    <main class="app-main">
      <!-- <div class="mx-auto p-3 w-10/12 h-5/6"> -->
      {#if currentPage.component === BatchJobManagement}
        <BatchJobManagement
          initialView={currentPage.batchJobView}
          on:sourceAnalysis={(event) => {
            sourceTraceRequest = event.detail;
            selectPage(sourceTracePage);
          }}
        />
      {:else if currentPage.component === DependencyTrace}
        <DependencyTrace
          initialSearch={sourceTraceRequest}
          on:initialSearchConsumed={() => (sourceTraceRequest = null)}
        />
      {:else}
        <svelte:component this={currentPage.component}></svelte:component>
      {/if}
      <!-- </div> -->
    </main>
  </div>
{/if}
