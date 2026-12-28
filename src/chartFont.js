// 차트(canvas) 글씨: css 를 쓸 수 없어 글꼴과 기본 크기를 여기서 정합니다.
//   제목·숫자처럼 차트 높이에 따라 달라지는 크기는 각 차트 파일(BarChart.svelte 등)에 있습니다.
import Chart from 'chart.js/auto';

const FONT_FAMILY = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const FONT_SIZE = 14; // 축 이름, 범례 (theme.css 의 --f-label 과 같게)

Chart.defaults.font.family = FONT_FAMILY;
Chart.defaults.font.size = FONT_SIZE;

// 글꼴 파일을 다 받기 전에 그린 차트는 다른 글꼴로 보이므로, 받은 뒤 한 번 다시 그립니다.
document.fonts.addEventListener('loadingdone', () => {
  Object.values(Chart.instances).forEach((chart) => chart.update('none'));
});
