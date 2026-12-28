<script lang="ts">
  import BarChart from "./BarChart.svelte";
  import PieChart from "./PieChart.svelte";
  import { onMount } from "svelte";
  import { rooturl , t} from '../aqtstore';
  let isLoading: boolean = true;
  let rdata: null = null;
  async function getData() {
    try{
    const res = await fetch($rooturl + "/dashboard");
    if (res.ok)
      return await res.json();
    else
      throw new Error(res.statusText);
    }catch(error){
      alert(error)
    }finally{
      isLoading = false;
    }
  }
  onMount(async () => {
     rdata = await getData();
  });
</script>
<style>
 
</style>
<!-- 홈: 창 크기에 맞춰 차트가 줄어들어 스크롤 없이 한 화면에 보입니다. 휴대폰에서는 차트를 크게 보이려고 아래로 스크롤합니다(theme.css 의 "휴대폰 홈"). -->
<div class="home-page mx-auto p-3 w-10/12 h-full overflow-hidden">
<div class="flex h-full flex-col">
  {#if rdata}
  <div class="home-section flex min-h-0 flex-1 flex-col bg-gray-700 rounded-lg">
    <div class="home-head flex w-full border-b-2 border-gray-500 items-center text-yellow-100">
        <h1 class="w-3/5 text-2xl tracking-tight p-3">{$t.dash.testTitle} {rdata[0]?.performnm} </h1>
        <h1 class="w-2/5 text-1xl tracking-tight text-end p-3">{$t.dash.date} {rdata[0]?.performdt}</h1>
    </div>
      <div class="home-charts flex min-h-0 flex-1 justify-between w-full p-3 pt-0">
        <div class="home-chart flex min-w-0 bg-gray-800 px-4 py-2 rounded-lg w-1/2 mx-1 justify-center ">
          <div class="relative h-full min-w-[min(100%,300px)] max-w-full aspect-[5/4]">
            <PieChart fill page={'S'} selData={rdata[0]} title={rdata[0]?.performnm}></PieChart>
          </div>
        </div>
        <div class="home-chart flex min-w-0 bg-gray-800 px-4 py-2 rounded-lg w-1/2 mx-1 justify-center ">
          <div class="relative h-full w-full min-w-0"><BarChart page={'S'} ></BarChart></div>
        </div>
      </div>
  </div>
  <div class="home-section flex min-h-0 flex-1 flex-col bg-gray-700 mt-3 rounded-lg">
    <div class="home-head flex w-full border-b-2 border-gray-500 items-center text-yellow-100 ">
      <h1 class="w-3/5 text-2xl tracking-tight p-3"> {$t.dash.dataTitle} {rdata[0]?.dataverifynm}</h1>
      <h1 class="text-1xl w-full text-end tracking-tight p-3">{$t.dash.date}  {rdata[0]?.dataverifydt} </h1>
    </div>
      <div class="home-charts flex min-h-0 flex-1 justify-between w-full p-3 pt-0">
        <div class="home-chart flex min-w-0 bg-gray-800 px-4 py-2 rounded-lg w-1/2 justify-center mx-1">
          <div class="relative h-full w-full min-w-0"><BarChart page={'D'} ></BarChart></div>
        </div>
        <div class="home-chart flex min-w-0 bg-gray-800 px-4 py-2 rounded-lg w-1/2 justify-center mx-1">
          <div class="relative h-full w-full min-w-0"><BarChart page={'M'} ></BarChart></div>
        </div>
      </div>
  </div>
  {/if}
</div>
</div>