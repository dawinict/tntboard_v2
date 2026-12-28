// 차트(canvas) 글씨: css 를 쓸 수 없어 글꼴과 기본 크기를 여기서 정합니다.
//   제목·숫자처럼 차트 높이에 따라 달라지는 크기는 각 차트 파일(BarChart.svelte 등)에 있습니다.
import Chart from 'chart.js/auto';
import { appliedZoom, screenZoom } from './screenZoom';

const FONT_FAMILY = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const FONT_SIZE = 14; // 축 이름, 범례 (theme.css 의 --f-label 과 같게)

Chart.defaults.font.family = FONT_FAMILY;
Chart.defaults.font.size = FONT_SIZE;

// 화면을 확대해도 차트가 흐려지지 않게, 확대한 만큼 촘촘하게 그립니다.
Chart.defaults.devicePixelRatio = () => window.devicePixelRatio * appliedZoom();

// 화면을 확대하면 차트가 마우스 위치를 잘못 읽어 다른 막대의 설명이 뜨므로, 차트에 전달되기 전에 위치를 바로잡습니다.
Chart.register({
  id: 'zoomMousePosition',
  beforeEvent(chart, args) {
    const { event, replay } = args;
    if (replay || appliedZoom() === 1 || !event.native?.clientX) return; // replay: 이미 바로잡은 위치
    const canvasRect = chart.canvas.getBoundingClientRect();
    event.x = (event.native.clientX - canvasRect.left) * (chart.width / canvasRect.width);
    event.y = (event.native.clientY - canvasRect.top) * (chart.height / canvasRect.height);
    args.inChartArea = chart.isPointInArea(event);
  },
});

const redrawCharts = () => Object.values(Chart.instances).forEach((chart) => chart.update('none'));
screenZoom.subscribe(redrawCharts);

// 글꼴 파일을 다 받기 전에 그린 차트는 다른 글꼴로 보이므로, 받은 뒤 한 번 다시 그립니다.
document.fonts.addEventListener('loadingdone', redrawCharts);
