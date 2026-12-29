<script lang="ts">
  import Chart, { Legend } from "chart.js/auto";
  import { onMount, onDestroy } from "svelte";
  import ChartDataLabels from "chartjs-plugin-datalabels";
  import { rooturl, intlMs, t } from "../aqtstore";
  import { WITHOUT_LOADING } from "../loading";
  import { theme, themeColor } from "../theme";
  // 플러그인 등록
  Chart.register(ChartDataLabels);

  // fill: 부모 칸 크기에 맞춰 줄고 늘어남 (홈 화면)
  let { page, selData, title, fill = false } = $props();
  let ctx, chartx, chartCanvas;
  let setConfig = false;
  
  let marginLegend = {
    id: "marginLegend",
    beforeInit(chart, legend, options) {
      console.log(chart.legend.fit);
      const fitValue = chart.legend.fit;
      chart.legend.fit = function fit() {
        fitValue.bind(chart.legend)();
        // return this.width +=50;
      };
    },
  };
  let config = {
    type: "pie",
    dispatchEvent,
    alert: "items-center",
    data: {
      labels: [],
      datasets: [
        {
          backgroundColor: [
            "#f0626f",
            "#2ea97d",
            "#8b6cf0",
            "#e8c3b9",
            "#c45850",
            // "rgba(255, 99, 132, 0.9)",   // 빨강 (선명한 대비)
            // "rgba(54, 162, 235, 0.9)",   // 파랑 (밝고 시원한 느낌)
            // "rgba(75, 192, 192, 0.9)",   // 청록색 (세련된 분위기)
            // "rgba(153, 102, 255, 0.9)",   // 보라 (차분하면서 대비)
            // "rgba(255, 206, 86, 0.9)"   // 노랑 (밝고 가시성 높음)
          ],
          data: [],
          // borderColor: ["#ff6380", "#3cba8f", "#b603ce", "#e8c3b0", "#c45850"],
          borderWidth: 0,
        },
      ],
    },

    options: {
      // responsive: true,
      maintainAspectRatio: !fill,
      // maintainAspectRatio: true,
      // aspectRatio: 1,
      plugins: {
        legend: {
          display: true,
          rtl:true,
          position: "right",
          labels: {
            color: () => themeColor("ink"),
            boxWidth: 16,
            font: {
              size: 16, // 범례 폰트 크기 조정
            },
          },
        },
        title: {
          display: true,
          text: "",
          font: (ctx: any) => ({ size: fill ? Math.max(14, Math.min(18, ctx.chart.height / 14)) : 18, weight: "normal" }),
          color: () => themeColor("ink"),
        },
        datalabels: {
          color: "white", // 텍스트 색상
          font: (ctx: any) => ({ size: fill ? Math.max(12, Math.min(23, ctx.chart.height / 13)) : 23 }),
          formatter: function (v, ctx) {
            let num = parseFloat(v); // 안전하게 숫자로 변환
            if (!isNaN(num) && num !== 0) {
              return num.toLocaleString(); // 숫자인 경우, 천 단위 콤마 추가
            }
            return "";
          },
        },
        layout: {
          margin: {
            left: 100, // 차트와 범례 사이의 여백 설정
          },
        },
      },
      // plugins:[marginLegend],
    },
  };
  export async function parentCall(fetchOptions = undefined) {
    const rdata = await getData(fetchOptions);
    chartDraw(rdata);
  }
  async function getData(fetchOptions = undefined) {
    let service = "";
    if (page === "S") service = "/dashboard/perftest_checkres";
    if (page === "P")
      service = "/performcomposit/perfcomp_checkres?tid=" + selData.tid;
    if (page === "T")
      service = "/testcomposit/testcomp_checkres?tid=" + selData.tid;
    const res = await fetch($rooturl + service, fetchOptions);
    if (res.ok) return await res.json();
    else throw new Error(res.statusText);
  }

  function setChartConfig(rdata){
    if(setConfig)return;
    let labels = [];
    if (page === "S") {
      //dashboard
      if (rdata[0].gb === "3") {
        // labels = ["향상", "미수행", "지연"];
        // labels = ["목표달성", "미수행", "미달성"];
        labels = $t.pie.pLabels;
      } else {
        labels = $t.pie.tLabels;
      }
    }else if (page === "P") {
      labels = $t.pie.pLabels;
    }else if (page === "T"){
      labels = $t.pie.tLabels;
    }
    config.data.labels = labels;
    setConfig = true;
  }
  function chartDraw(rdata) {
    setChartConfig(rdata);
    let labels = [];
    let datas = [];
    if (page === "S") {
      datas = [rdata[0].scnt, rdata[0].nocnt, rdata[0].delay];
    } else if (page === "P") {
      //성능
      datas = [rdata[0].scnt, rdata[0].nocnt, rdata[0].delay];
    } else {
      //테스트
      datas = [rdata[0].scnt, rdata[0].nocnt, rdata[0].fcnt];
    }
    let totCnt = rdata[0].tcnt;
    
    config.data.datasets[0].data = datas;
    config.options.plugins.title.text = (title === undefined ? "" : title) + " " + $t.pie.target + totCnt + $t.pie.cnt;
    chartx.update();
  }

  // 다크·라이트 모드를 바꾸면 차트 글자와 눈금 색도 다시 그림
  onDestroy(theme.subscribe(() => chartx?.update("none")));
  onMount(async () => {
    ctx = chartCanvas.getContext("2d");
    chartx = new Chart(ctx, config);
    await parentCall();
  });

  const interval = setInterval(() => parentCall(WITHOUT_LOADING), $intlMs); // 자동 새로고침 때는 로딩창을 띄우지 않음

  if(page !== "S")clearInterval(interval);
  onDestroy(() => clearInterval(interval));
</script>

<canvas bind:this={chartCanvas} id="myChart"></canvas>
