<script>
  import Chart from "chart.js/auto";
  import ChartDataLabels from "chartjs-plugin-datalabels";
  import { onMount, onDestroy } from "svelte";
  import { rooturl, intlMs, t } from "../aqtstore";
  import { WITHOUT_LOADING } from "../loading";
  import { theme, themeColor } from "../theme";
  // 플러그인 등록
  Chart.register(ChartDataLabels);

  let { page } = $props();
  let ctx, chartx, chartCanvas;
  let setConfig = false;

  // ---------- 설정: 부서별 파일 차트 2개 (D: IN 파일, M: OUT 파일) ----------
  // count 는 서버가 보내는 값의 이름, stack 이 같은 것끼리 한 막대로 쌓임
  const SAMPLE_MARK = " (예시)";
  const FILE_CHARTS = {
    D: {
      title: $t.bar.title2,
      bars: [
        { label: $t.bar.label1, color: "#3182f6", stack: "target", count: "inTargetCount" },
        { label: $t.bar.label2, color: "#f0626f", stack: "result", count: "inDoneCount" },
      ],
    },
    M: {
      title: "OUT FILE 검증 결과",
      bars: [
        { label: $t.bar.label1, color: "#3182f6", stack: "target", count: "outTargetCount" },
        { label: "일치", color: "#2ea97d", stack: "result", count: "outMatchCount" },
        { label: "불일치", color: "#f0626f", stack: "result", count: "outMismatchCount" },
      ],
    },
  };

  // 부서별 파일 차트: 왼쪽 막대는 대상, 오른쪽 막대는 결과
  function drawFileChart(deptRows) {
    const { title, bars } = FILE_CHARTS[page];
    const hasSample = deptRows.some((row) => row.sampleYn === "Y");
    config.options.plugins.title.text = hasSample ? title + SAMPLE_MARK : title;
    config.data.labels = deptRows.map((row) => row.deptName);
    bars.forEach((bar, index) => {
      config.data.datasets[index].data = deptRows.map((row) => row[bar.count]);
    });
  }

  // 막대 위 숫자 크기. 좁은 차트(휴대폰)는 막대가 가늘어 옆 숫자와 겹치므로 작게 고정
  function barLabelSize(chart) {
    if (chart.width < 400) return 12;
    return Math.max(12, Math.min(18, chart.height / 14));
  }

  let config = {
    type: "bar",
    data: {
      datasets: [
        {
          label: $t.bar.label1, // 첫 번째 데이터셋
          backgroundColor: ["#3182f6"], // 색상
          // backgroundColor: ["#4427eea3"], // 색상
          borderRadius: 6,
        },
        {
          label: $t.bar.label2, // 두 번째 데이터셋
          // data: [7, 11, 5, 8, 3],
          backgroundColor: ["#f0626f"],
          // backgroundColor: ["#ff6384a3"],
          // borderColor: 'rgba(54, 162, 235, 1)',
          borderRadius: 6,
        },
      ],
    },
    options: {
      maintainAspectRatio: false, // 부모 칸 크기에 맞춤 (홈 화면을 스크롤 없이 보이게)
      interaction: {
      mode: "index" ,
      intersect: false,
    },
      scales: {
        x: {
          // stacked: true  // x축에 대해 스택되도록 설정
          ticks: {
            color: () => themeColor("ink3"), // X축 레이블 글씨 색상 설정
          },
          grid: {
            display: true, // 그리드 표시 여부
            color: () => themeColor("line"), // 그리드 색상
          },
        },
        y: {
          // stacked: true  // y축에 대해 스택되도록 설정
          ticks: {
            color: () => themeColor("ink3"), // X축 레이블 글씨 색상 설정
          },
          grid: {
            display: true, // 그리드 표시 여부
            color: () => themeColor("line"), // 그리드 색상
          },
        },
      },
      plugins: {
        datalabels: {
          color: ["white"], // 텍스트 색상
          // color: 'white', // 텍스트 색상
          font: (ctx) => ({ size: barLabelSize(ctx.chart) }),
          // formatter: function(v, ctx) {return v.toLocaleString() }
          formatter: function (v, ctx) {
            let num = parseFloat(v); // 안전하게 숫자로 변환
            if (!isNaN(num) && num !== 0) {
              return num.toLocaleString(); // 숫자인 경우, 천 단위 콤마 추가
            }
            return "";
          },
        },
        title: {
          display: true,
          text: "",
          font: (ctx) => ({ size: Math.max(14, Math.min(18, ctx.chart.height / 14)), weight: "normal" }),
          color: () => themeColor("ink"),
        },
        legend: {
          display: true, // 범례 표시 여부
          labels: { color: () => themeColor("ink2") },
          boxWidth: 14,
        },
      },
    },
  };

  export async function parentCall() {
    const rdata = await getData();
    chartDraw(rdata);
  }
  async function getData(fetchOptions = undefined) {
    let service = "";
    if (page === "S") service = "/dashboard/perftest_list";
    else service = "/dashboard/dept_file_cnt";

    const res = await fetch($rooturl + service, fetchOptions);
    if (res.ok) return await res.json();
    else throw new Error(res.statusText);
  }
  function setChartConfig(rdata){
    if(setConfig)return;
    if (page === "S") {
      if (rdata[0].gb === "3") config.data.datasets[1].label = $t.bar.label3;
      else config.data.datasets[1].label = $t.bar.label4;
      if (rdata[0].gb === "3") {
        if (config.data.datasets.length == 2) {
          config.data.datasets.push({
            label: $t.bar.label5, // 두 번째 데이터셋
            backgroundColor: ["#8b6cf0"],
            // borderWidth: 1,
            borderRadius: 6,
          });
          config.data.datasets.push({
            label: $t.bar.label6, // 두 번째 데이터셋
            backgroundColor: ["#2ea97d"],
            // borderWidth: 1,
            borderRadius: 6,
          });
        }
      } else {
        if (config.data.datasets.length == 2) {
          config.data.datasets.push({
            label: $t.bar.label7, // 두 번째 데이터셋
            backgroundColor: ["#8b6cf0"],
            // borderWidth: 1,
            borderRadius: 6,
          });
          config.data.datasets.push({
            label: $t.bar.label6, // 두 번째 데이터셋
            backgroundColor: ["#2ea97d"],
            // borderWidth: 1,
            borderRadius: 6,
          });
        }
      }
      config.options.scales.x.stacked = true;
      config.options.scales.y.stacked = true;
      config.data.datasets[0].stack = "group1";
      config.data.datasets[1].stack = "group2";
      config.data.datasets[2].stack = "group2";
      config.data.datasets[3].stack = "group2";
      config.data.datasets[2].color = "black";
      config.options.plugins.title.text = $t.bar.title1;
    } else {
      // 부서별 파일 차트
      config.data.datasets = FILE_CHARTS[page].bars.map((bar) => ({
        label: bar.label,
        backgroundColor: bar.color,
        borderRadius: 6,
        stack: bar.stack,
      }));
      config.options.scales.x.stacked = true;
      config.options.scales.y.stacked = true;
    }
    setConfig = true;
  }
  function chartDraw(rdata) {
    setChartConfig(rdata);
    if (page === "S") {
      //성능
      let apnms = [];
      let tcnts = [];
      let scnts = [];
      let delays = [];
      let nocnts = [];
      let totCnt = 0;

      rdata.forEach((element) => {
        apnms.push(element.apnm);
        tcnts.push(element.tcnt);
        scnts.push(element.scnt);
        delays.push(element.delay);
        nocnts.push(element.nocnt);
        totCnt += element.tcnt;
      });
      config.data.labels = apnms;
      config.data.datasets[0].data = tcnts;
      config.data.datasets[1].data = scnts;
      config.data.datasets[2].data = delays;
      config.data.datasets[3].data = nocnts;

    } else {
      drawFileChart(rdata);
    }
    chartx.update();
  }

  const interval = setInterval(async () => {
    const rdata = await getData(WITHOUT_LOADING); // 자동 새로고침 때는 로딩창을 띄우지 않음
    chartDraw(rdata);
  }, $intlMs);

  // 다크·라이트 모드를 바꾸면 차트 글자와 눈금 색도 다시 그림
  onDestroy(theme.subscribe(() => chartx?.update("none")));
  onMount(async () => {
    ctx = chartCanvas.getContext("2d");
    chartx = new Chart(ctx, config);
    const rdata = await getData();
    chartDraw(rdata);
  });

  onDestroy(() => clearInterval(interval));
</script>

<canvas bind:this={chartCanvas} id="myChart" class="flex"></canvas>
