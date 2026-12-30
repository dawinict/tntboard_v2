<script lang="ts">
  import DonutChart from "../lib/DonutChart.svelte";
  import { onMount, onDestroy } from "svelte";
  import { rooturl, intlMs } from "../aqtstore";
  import { WITHOUT_LOADING } from "../loading";
  import TransformBoardDetail from "./TransformBoardDetail.svelte";

  let rdata;
  let chardata;
  let selectedValues;
  let getscenariodetaildata;
  let childMessage = "";

  let mid;
  let mid1;
  let sts;
  let sts1;
  let wsts;
  let wsts1;
  let scgrp;
  //let scenarioselect;
  let selected = true;

  //         "midnm": "3차 본이행",
  //         "mgb": 1,
  //         "mgbnm": "이행리허설",
  //         "startdt": "2025-02-20",
  //         "enddt": "2025-02-20",
  //         "scenario": 110

  let latestMid = 0;

  // 그래프 배치: 스크롤 없이 영역에 맞고 그래프가 가장 크게 나오는 열 수를 고름
  //   topRow = true 이면 첫 그래프(전체)를 맨 윗줄 전체 너비로, 아니면 모두 같은 크기로 놓음
  let boxW = 0;
  let boxH = 0;
  const GAP = 8;
  function boardLayout(count: number, width: number, height: number) {
    let best = { cols: 1, rows: Math.max(count, 1), topRow: false, score: -Infinity };
    for (const topRow of [true, false]) {
      const cells = topRow ? count - 1 : count;
      for (let cols = 1; cols <= Math.max(cells, 1); cols += 1) {
        const rows = Math.ceil(cells / cols) + (topRow ? 1 : 0);
        const w = (width - GAP * (cols - 1)) / cols;
        const h = (height - GAP * (rows - 1)) / rows;
        const score = Math.min(w, (h - 80) * 1.7) * (topRow ? 1.15 : 1); // 80: 건수·버튼 줄 높이
        if (w >= 240 && score > best.score) best = { cols, rows, topRow, score };
      }
    }
    return best;
  }
  $: board = boardLayout(chardata?.length ?? 0, boxW, boxH);

  async function getData() {
    let service = "/transformboard";
    const transformboard = await fetch($rooturl + service);
    console.log(transformboard);

    if (transformboard.ok) return await transformboard.json();
    else throw new Error(transformboard.statusText);
  }
  // 차트 데이타
  async function getDataList(fetchOptions?: RequestInit) {
    let transformboardlist = "/transformboard/transbo_list?mid=" + rdata[0].mid;
    const transformboardList = await fetch($rooturl + transformboardlist, fetchOptions);
    //console.log(+transformboardList);

    if (transformboardList.ok) return await transformboardList.json();
    else throw new Error(transformboardList.statusText);
  }

  // 시나리오 상세내용 조회  sts:9 전체 시나리오 조회 selectedValues.mid,99,5
  async function getScenarioDetail(
    mid: number,
    scenarioAll: number,
    sts: number,
    scgrp: string,
  ) {
    selected = false;
    mid1 = mid; //mid 5
    wsts1 = scenarioAll; //99
    scgrp = scgrp;
    sts1 = sts; //5 전체 보기시 구분값값
    //mid={mid} wsts={scenarioAll} sts={gsts}

    // alert(mid)
    // alert(scenarioAll)
    // alert(sts)
    // if (sts  != 5) {
    //   let transformboardlist="/transformscenario/transsc_list?mid="+mid+"&wstat="+scenarioAll
    //   const transformboardScenario = await fetch($rooturl+transformboardlist);
    //   if (transformboardScenario.ok){
    //     getscenariodetaildata= await transformboardScenario.json();
    //      selected=false;
    //      mid=mid;
    //      gsts=sts;
    //     return getscenariodetaildata;
    //     }else{
    //       throw new Error(transformboardScenario.statusText);
    //     }

    // }else{
    //   //alert("5 입니다");
    //     let transformboardlist="/transformscenario/transsc_list?mid="+mid+"&wstat="+scenarioAll
    //     const transformboardScenario = await fetch($rooturl+transformboardlist);
    //     console.log("transformboardScenario==5"+transformboardScenario);

    //     if (transformboardScenario.ok){
    //     getscenariodetaildata= await transformboardScenario.json();
    //      selected=false;
    //      mid=mid;
    //      gsts=sts;
    //     return getscenariodetaildata;
    //     }else{
    //       throw new Error(transformboardScenario.statusText);
    //     }
    // }
  }

  //const handleRowClick = (idx) => {
  //  selectedRow = idx; // 현재 클릭된 row의 seq를 기준으로 선택 상태 설정
  //  currentPage = 1;
  //};

  let clickedText: string = ""; // 클릭한 텍스트를 저장할 변수
  let PageTitle = "";
  // 박스 데이터 타입 정의
  interface BoxData {
    title: string;
    value: string;
  }

  // 초기 시간 상태
  let currentTime: string = new Date().toLocaleString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  // 동기화 시간 상태
  let chartSyncTime: string | null = null;
  let newtime = false;
  // 동기화 버튼 클릭 이벤트 처리
  // const handleSyncClick = () => {
  //   const currentTime = new Date().toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); // 현재 시간 가져오기
  //   chartSyncTime =  currentTime; // 동기화 시간 상태 업데이트
  //   newtime = true;
  //   // 5초 후에 시간을 다시 갱신하도록 설정
  //   setTimeout(() => {
  //     const updatedTime = new Date().toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  //     chartSyncTime = updatedTime; // 5초 후 갱신된 시간 업데이트
  //     newtime = false; // 시간이 갱신되었으므로, `newtime`을 다시 false로 설정
  //   }, $intlMs); // 5초 뒤에 실행
  // };

  //  const interval =setInterval(() => {
  //      currentTime = new Date().toLocaleString('en-GB', {
  //        hour: '2-digit',
  //        minute: '2-digit',
  //        second: '2-digit'
  //      });
  //    }, $intlMs) // 5초마다 시간 갱신

  //시간 업데이트 함수
  const updateTime = () => {
    const now = new Date();
    currentTime = now.toLocaleTimeString(); // 현재 시간을 시:분:초 형식으로 표시
  };

  // 화면을 떠나면 자동 새로고침을 멈춤. onMount 가 async 라서 return 으로 돌려준 정리 함수는 불리지 않음
  let timeInterval;
  let datainterval;
  let isClosed = false;
  onDestroy(() => {
    isClosed = true;
    clearInterval(timeInterval);
    clearInterval(datainterval);
  });

  clearInterval(currentTime);
  onMount(async () => {
    rdata = await getData();
    if (rdata && rdata.length > 0) {
      latestMid = rdata[0].mid;
    }
    selectedValues = rdata[0];

    //시나리오 상세 조회
    //  getscenariodetaildata= await getScenarioDetail(selectedValues.mid,99);
    // if (sts !=5) {
    //   getscenariodetaildata= await getScenarioDetail(selectedValues.mid,99);
    //   selected=false;
    // } else {

    //selectedValues.midnm=selectedValues.midnm;
    chardata = await getDataList();
    if (isClosed) return; // 첫 조회가 끝나기 전에 화면을 떠난 경우
    updateTime();
    timeInterval = setInterval(updateTime, $intlMs);
    datainterval = setInterval(async () => {
      chardata = await getDataList(WITHOUT_LOADING); // 자동 새로고침 때는 로딩창을 띄우지 않음
    }, $intlMs);
  });

  // Handle the click event on the date inputs

  // 텍스트 박스를 클릭했을 때 실행되는 함수
  const handleTextClick = async (
    enddt: string,
    midnm: string,
    mid: string,
    index: number,
  ) => {
    PageTitle = "";

    clickedText = enddt; // 클릭한 텍스트를 clickedText에 저장
    PageTitle = midnm;
    selectedValues.midnm = PageTitle;
    selectedValues.enddt = clickedText;
    selectedValues.mid = mid;
    if (index == 0) {
      rdata = await getData();
      if (rdata && rdata.length > 0) {
        latestMid = rdata[0].mid;
      }
      selectedValues = rdata[0];
    }
    //왼쪽 차수별 이행 상황판 클릭한 값으로 조회 후 차트 조회
    chardata = selectedDataList(mid);
    chardata = await selectedDataList(mid);
  };
  // 왼쪽 상황판 클릭 시
  const selectedDataList = async (mid: string) => {
    let transformboardlist = "/transformboard/transbo_list?mid=" + mid;
    let result = await fetch($rooturl + transformboardlist);
    // console.log(result);

    if (result.ok) return result.json();
    else throw new Error(result.statusText);
  };
  function handleChildEvent(event) {
    childMessage = event.detail; // 자식에서 전달된 값 저장
    scgrp = childMessage.scgrp;
    getScenarioDetail(childMessage.mid, childMessage.flag, childMessage.scgrp);
  }
</script>

{#if selected}
  <div class="fit-page fit-screen mx-auto p-3 w-12/12 h-5/6">
    <div class="fit-row flex justify-start">
      <!-- <div class="w-3/12 bg-gray-700 rounded-lg flex-wrap p-3 h-max" > -->
      <div class="fit-side w-3/12 bg-gray-700 rounded-lg flex-wrap p-3">
        <div
          class="flex mb-3 border border-gray-100 rounded border-zinc-600 text-zinc-100"
        >
          <label
            class="px-3 w-full py-2 border-gray-100 border-r border-l bg-zinc-700 border-zinc-600"
            >차수별 이행 상황판</label
          >
        </div>
        {#each rdata as item, index}
          {#if index == 0 || (rdata[index].mgb != rdata[index - 1].mgb && index != 0)}
            {#if index == 0}
              <div
                class="flex mb-3 border border-gray-100 rounded border-zinc-600 text-zinc-100 bg-lime-600"
                on:click={() =>
                  handleTextClick(item.enddt, item.midnm, item.mid, index)}
              >
                <!-- <label class="px-3 w-full py-2 border-gray-100 border-r border-l bg-lime-600 border-zinc-600 " >{item.mgbnm} </label> -->
                <label
                  class="px-3 w-2/5 py-2 border-gray-100 border-r border-l bg-lime-600 border-zinc-600"
                  >{item.midnm}</label
                >
                <input
                  type="text"
                  class="w-3/5 pl-3 border-gray-100 border-r bg-lime-600 border-zinc-600"
                  readonly
                  value={item.enddt}
                />
              </div>
            {:else}
              <div
                class="flex mb-3 border border-gray-100 rounded border-zinc-600 text-zinc-100"
                style="margin-top: clamp(12px, calc(100 * var(--vh) - 690px), 260px);"
              >
                <label
                  class="px-3 w-full py-2 border-gray-100 border-r border-l bg-slate-700 border-zinc-600"
                  >과거이력
                </label>
              </div>
            {/if}
          {/if}
          {#if index != 0}
            <div
              class="flex mb-3 border border-gray-100 rounded border-zinc-600 text-zinc-100"
              on:click={() =>
                handleTextClick(item.enddt, item.midnm, item.mid, index)}
            >
              <label
                class="px-3 w-2/5 py-2 border-gray-100 border-r border-l bg-zinc-700 border-zinc-600"
                >{item.midnm}</label
              >
              <input
                type="text"
                class="w-3/5 pl-3 border-gray-100 border-r bg-zinc-700 border-zinc-600"
                readonly
                value={item.enddt}
              />
            </div>
          {/if}
        {/each}
      </div>

      <div
        class="fit-card w-12/12 bg-gray-700 rounded-lg flex-wrap p-3 mx-1 w-full text-center"
      >
        <div class="fit-donut-head">
        {#if selectedValues}
          <label
            class="px-3 w-2/5 py-2 border-gray-100 border-r border-l bg-lime-600 border-zinc-600"
            >단계:</label
          >
          <input
            type="text"
            class=" pl-3 mx-2 border-gray-100 border-r bg-zinc-700 border-zinc-600 text-zinc-100"
            disabled
            value="{selectedValues.midnm} 전광판"
          />

          <label
            class="px-3 w-2/5 py-2 border-gray-100 border-r border-l bg-lime-600 border-zinc-600"
            >차수:</label
          >
          <input
            type="text"
            class=" pl-3 mx-2 border-gray-100 border-r bg-zinc-700 border-zinc-600 text-zinc-100"
            disabled
            value={selectedValues.midnm}
          />

          <label
            class="px-3 w-2/5 py-2 border-gray-100 border-r border-l bg-lime-600 border-zinc-600"
            >수행일자:</label
          >
          <input
            type="text"
            class=" pl-3 mx-2 border-gray-100 border-r bg-zinc-700 border-zinc-600 text-zinc-100"
            disabled
            value={selectedValues.enddt}
          />
        {/if}

        <!-- 동기화 시간 표시 -->
        <label
          class="px-3 w-2/5 py-2 border-gray-100 border-r border-l bg-lime-600 border-zinc-600"
          >시간:</label
        >
        {#if newtime == true}
          <input
            type="text"
            class=" pl-3 border-gray-100 border-r bg-zinc-700 border-zinc-600 text-zinc-100 mr-10"
            disabled
            value={chartSyncTime}
          />
        {:else}
          <input
            type="text"
            class=" pl-3 border-gray-100 border-r bg-zinc-700 border-zinc-600 text-zinc-100 mr-10"
            disabled
            value={currentTime}
          />
        {/if}

        <!-- 동기화 버튼과 시간 표시 -->
        <!-- <button
        class="bg-gray-500 hover:bg-sky-500 text-yellow-100 py-2 px-4 rounded focus:outline-none focus:shadow-outline" on:click={handleSyncClick}>동기화 </button> 
        
        on:click|preventDefault={ _=> {cnm=BulkRegistrationOfUsers;pageNm = "사용자 관리";menuIdx = idx}}>사용자 관리
        -->

        <button
          class="bg-gray-500 hover:bg-sky-500 text-yellow-100 py-2 px-4 rounded focus:outline-none focus:shadow-outline ml-17"
          on:click={() => {
            getScenarioDetail(selectedValues.mid, 99, 5);
          }}
          >전체시나리오
        </button>
        <!-- <button class="bg-gray-500 hover:bg-sky-500 text-yellow-100 py-2 px-4 rounded focus:outline-none focus:shadow-outline ml-17" on:click={() => { selected = false; }}>전체시나리오테스트 </button>  -->
        </div>
        <!-- 그래프: 첫 번째는 전체, 나머지는 시나리오 그룹별 -->
        <div
          class="fit-donuts"
          bind:clientWidth={boxW}
          bind:clientHeight={boxH}
          style="gap: {GAP}px; grid-template-columns: repeat({board.cols}, minmax(0, 1fr)); grid-template-rows: repeat({board.rows}, minmax(0, 1fr));"
        >
          {#if chardata}
            {#each chardata as item, idx}
              <div
                class="fit-donut bg-gray-800 rounded-lg"
                style={idx === 0 && board.topRow ? "grid-column: 1 / -1" : ""}
              >
                <DonutChart {item} on:message={handleChildEvent} />
              </div>
            {/each}
          {/if}
        </div>
      </div>
    </div>
  </div>
{:else}
  <TransformBoardDetail
    mid={mid1}
    wsts={wsts1}
    sts={sts1}
    {scgrp}
    isPast={mid1 != latestMid}
    midnm={selectedValues.midnm}
  ></TransformBoardDetail>
{/if}

<style>
</style>
