<script lang="ts">
  import DashBoard from "./lib/DashBoard.svelte";
  import Project from "./lib/Project.svelte";
  import BarChart from "./lib/BarChart.svelte";
  import PerformComposit from "./lib/PerformComposit.svelte";
  import LoadDataVerifyResult from "./lib/LoadDataVerifyResult.svelte";
  import DataVerification from "./lib/DataVerification.svelte";
  import DataVerification2 from "./lib/DataVerification2.svelte";
  import DependencyTrace from "./lib/DependencyTrace.svelte";
  import SourceMenuSummary from "./lib/SourceMenuSummary.svelte";
  import TransferHistory from "./lib/TransferHistory.svelte";
  import Login from "./lib/Login.svelte";
  import HelpManagement from "./lib/HelpManagement.svelte";
  import UserUploadManagement from "./lib/UserUploadManagement.svelte";
  import TransformBoard from "./lib/TransformBoard.svelte";
  import TestComposit from "./lib/TestComposit.svelte";
  import LoadDataUploadManagement from "./lib/LoadDataUploadManagement.svelte"; //성능 Data 관리
  import ScenarioUploadManagement from "./lib/ScenarioUploadManagement.svelte";
  import PerformUploadManagement from "./lib/PerformUploadManagement.svelte";
  import CommonCodeManagement from "./lib/CommonCodeManagement.svelte";
  import EnvCodeManagement from "./lib/EnvCodeManagement.svelte";
  import ParserRuleManagement from "./lib/ParserRuleManagement.svelte";
  import BatchJobManagement from "./lib/BatchJobManagement.svelte";
  import BatchChainList from "./lib/BatchChainList.svelte";
  import CommonCodeComponentExample from "./lib/CommonCodeComponentExample.svelte";
  import ScriptExecution from "./lib/ScriptExecution.svelte";
  import ExecScriptManagement from "./lib/ExecScriptManagement.svelte";
  import type { Component } from "svelte";
  import { isLogged, userid, t } from "./aqtstore";
  import { onMount } from "svelte";
  import Parent from "./lib/Parent.svelte";
  type MenuItem = { pageNm: string; cnm: Component };
  let cnm: Component = DashBoard;
  let pageNm = "모니터링 종합";
  let menuIdx = 0;
  let batchJobView: "list" | "history" = "list";
  let sourceTraceRequest: { deptSeCd: string; bizSeCd: string; jobId: string } | null = null;
  let menus: MenuItem[] = [
    { pageNm: "홈", cnm: DashBoard },
    { pageNm: "테스트", cnm: TestComposit },
    { pageNm: "성능", cnm: PerformComposit },
    { pageNm: "데이터", cnm: LoadDataVerifyResult },
    { pageNm: "이관 이력", cnm: TransferHistory },
    { pageNm: "분석", cnm: DependencyTrace },
    { pageNm: "데이터검증", cnm: DataVerification },
    { pageNm: "배치작업", cnm: BatchJobManagement },
    { pageNm: "이행", cnm: TransformBoard },

    { pageNm: "관리자", cnm: UserUploadManagement }
    //{ pageNm: "도움말", cnm: HelpManagement },
    //  ,{pageNm:"임시",cnm:Parent}
  ];

  // 관리자 메뉴와 파일 종속성 추적 메뉴는 관리자에게만 보여줍니다.
  $: visibleMenus = menus.filter(
    (item) =>
      (item.pageNm !== "관리자" && item.pageNm !== "") ||
      $isLogged === 1
  );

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

<!-- {#if !$isLogged} -->
{#if $isLogged === null}
  <Login></Login>
{:else}
  <div class="min-h-full">
    <nav class="bg-gray-800 bb1gray">
      <!-- <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8"> -->
      <div class="mx-auto w-10/12 px-4 sm:px-6 lg:px-8">
        <div class="flex h-16 items-center justify-between">
          <div class="flex items-center">
            <div
              class="shrink-0 text-white font-bold text-2xl italic font-serif"
            >
              <!-- <img src="/src/img/top2.png" class="object-contain"> -->
              T&T Board
            </div>
            <div class="hidden md:block">
              <ul class="ml-10 flex items-baseline space-x-4">
                {#each visibleMenus as item, idx}
                  <li class="py-1">
                    {#if item.pageNm === "관리자"}
                      <div
                        class="group relative dropdown px-4 rounded-md px-3 py-2 text-sm font-medium text-gray-300"
                      >
                        <a
                          class="rounded-md px-3 py-2 text-sm font-medium {idx ===
                          menuIdx
                            ? 'text-white bg-gray-900'
                            : 'text-gray-300 hover:bg-gray-700 hover:text-white'}"
                          >관리자</a
                        >
                        <div
                          class="group-hover:block dropdown-menu absolute z-50 hidden h-auto"
                        >
                          <ul class="top-0 w-48 bg-gray-900 shadow px-6 py-1">
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = UserUploadManagement;
                                  pageNm = "사용자 관리";
                                  menuIdx = idx;
                                }}>사용자 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = PerformUploadManagement;
                                  pageNm = "성능 Data 관리";
                                  menuIdx = idx;
                                }}>성능 Data 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = LoadDataUploadManagement;
                                  pageNm = "Data 검증 관리";
                                  menuIdx = idx;
                                }}>Data 검증 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = ScenarioUploadManagement;
                                  pageNm = "시나리오 관리";
                                  menuIdx = idx;
                                }}>시나리오 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = CommonCodeManagement;
                                  pageNm = "공통 코드 관리";
                                  menuIdx = idx;
                                }}>공통 코드 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = EnvCodeManagement;
                                  pageNm = "환경변수 코드 관리";
                                  menuIdx = idx;
                                }}>환경변수 코드 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = ParserRuleManagement;
                                  pageNm = "코드 분석룰 관리";
                                  menuIdx = idx;
                                }}>코드 분석룰 관리</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = CommonCodeComponentExample;
                                  pageNm = "공통 코드 연동 예제";
                                  menuIdx = idx;
                                }}>공통 코드 연동 예제</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = ScriptExecution;
                                  pageNm = "스크립트 실행";
                                  menuIdx = idx;
                                }}>스크립트 실행</a
                              >
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={(_) => {
                                  cnm = ExecScriptManagement;
                                  pageNm = "스크립트 실행 관리";
                                  menuIdx = idx;
                                }}>스크립트 실행 관리</a
                              >
                            </li>
                          </ul>
                        </div>
                      </div>
                    {:else if item.pageNm === "배치작업"}
                      <div class="group relative dropdown px-4 rounded-md px-3 py-2 text-sm font-medium text-gray-300">
                        <a
                          class="rounded-md px-3 py-2 text-sm font-medium {idx === menuIdx
                            ? 'text-white bg-gray-900'
                            : 'text-gray-300 hover:bg-gray-700 hover:text-white'}"
                        >배치작업</a>
                        <div class="group-hover:block dropdown-menu absolute z-50 hidden h-auto">
                          <ul class="top-0 w-48 bg-gray-900 shadow px-6 py-1">
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={() => {
                                  cnm = BatchJobManagement;
                                  batchJobView = "list";
                                  pageNm = "배치작업목록";
                                  menuIdx = idx;
                                }}>배치작업목록</a>
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={() => {
                                  cnm = BatchJobManagement;
                                  batchJobView = "history";
                                  pageNm = "배치작업이력";
                                  menuIdx = idx;
                                }}>배치작업이력</a>
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={() => {
                                  cnm = BatchChainList;
                                  pageNm = "배치체인";
                                  menuIdx = idx;
                                }}>배치체인</a>
                            </li>
                          </ul>
                        </div>
                      </div>
                    {:else if item.pageNm === "분석"}
                      <div class="group relative dropdown px-4 rounded-md px-3 py-2 text-sm font-medium text-gray-300">
                        <button
                          type="button"
                          class="rounded-md px-3 py-2 text-sm font-medium {idx === menuIdx
                            ? 'text-white bg-gray-900'
                            : 'text-gray-300 hover:bg-gray-700 hover:text-white'}"
                        >분석</button>
                        <div class="group-hover:block dropdown-menu absolute z-50 hidden h-auto">
                          <ul class="top-0 w-48 bg-gray-900 shadow px-6 py-1">
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={() => {
                                  cnm = DependencyTrace;
                                  pageNm = "소스분석";
                                  menuIdx = idx;
                                }}>소스분석</a>
                            </li>
                            <li class="py-1">
                              <a
                                href="#"
                                class="menu-item"
                                on:click|preventDefault={() => {
                                  cnm = SourceMenuSummary;
                                  pageNm = "소스 통계";
                                  menuIdx = idx;
                                }}>소스 통계</a>
                            </li>
                          </ul>
                        </div>
                      </div>
                    {:else}
                      <a
                        href="#"
                        class="rounded-md px-3 py-2 text-sm font-medium {idx ===
                        menuIdx
                          ? 'text-white bg-gray-900'
                          : 'text-gray-300 hover:bg-gray-700 hover:text-white'}"
                        on:click|preventDefault={(_) => {
                          cnm = item.cnm;
                          pageNm = item.pageNm;
                          menuIdx = idx;
                        }}>{item.pageNm}</a
                      >
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>
          </div>
          <span class="text-yellow-100 text-lg">{$t.com.nowDate} {today}</span>
        </div>
      </div>
    </nav>
    <main class="bg-gray-800">
      <!-- <div class="mx-auto p-3 w-10/12 h-5/6"> -->
      {#if cnm === BatchJobManagement}
        <BatchJobManagement
          initialView={batchJobView}
          on:sourceAnalysis={(event) => {
            sourceTraceRequest = event.detail;
            cnm = DependencyTrace;
            pageNm = "소스분석";
            menuIdx = menus.findIndex((item) => item.cnm === DependencyTrace);
          }}
        />
      {:else if cnm === DependencyTrace}
        <DependencyTrace
          initialSearch={sourceTraceRequest}
          on:initialSearchConsumed={() => (sourceTraceRequest = null)}
        />
      {:else if cnm === SourceMenuSummary}
        <SourceMenuSummary />
      {:else}
        <svelte:component this={cnm}></svelte:component>
      {/if}
      <!-- </div> -->
    </main>
  </div>
{/if}

<style lang="postcss">
  :global(html) {
    background-color: theme(colors.gray.100);
  }
  .bb1gray {
    border-bottom: 1px solid gray;
  }
</style>
