/** @type {import('tailwindcss').Config} */

// 다크 / 라이트 모드 색상 (실제 색 값은 src/theme.css 의 --c-... 에 있습니다)
//   화면마다 쓰던 bg-gray-700, text-yellow-100 같은 이름은 그대로 두고, 이름이 가리키는 색만 여기서 정합니다.
//   밝은 배경(bg-white, bg-gray-100 ...)과 그 위의 어두운 글자(text-gray-800 ...)는 같은 카드·글자 색으로 모아 모드에 따라 함께 바뀝니다.
const color = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const INSET = color("inset");
const CARD = color("card");
const SOFT = color("soft");
const HEAD = color("head");
const BUTTON = color("button");
const BUTTON_HOVER = color("button-hover");
const LINE = color("line");
const INK = color("ink");
const INK2 = color("ink2");
const INK3 = color("ink3");
const BLUE = color("blue");
const BLUE_SOFT = color("blue-soft");
const BLUE_BG = color("blue-bg");
const ROW_HOVER = color("row-hover");
const SELECTED = color("sel");
const GREEN = color("green");
const GREEN_BG = color("green-bg");
const GREEN_HOVER = color("green-hover");
const GREEN_LINE = color("green-line");
const RED = color("red");
const RED_BG = color("red-bg");
const RED_LINE = color("red-line");
const AMBER = color("amber");
const AMBER_BG = color("amber-bg");
const GRAY400 = color("gray400");
// 두 모드에서 같은 색
const OVERLAY = "#0b0b0e";
const BLUE_BUTTON = "#3182f6";
const BLUE_HOVER = "#2272eb";
const RED_BUTTON = "#a63340";

const neutralBackground = {
  50: CARD, 100: CARD, 200: SOFT, 300: BUTTON, 400: GRAY400, 500: BUTTON,
  600: BUTTON, 700: CARD, 800: INSET, 900: CARD, 950: OVERLAY,
};
const neutralText = {
  50: INK, 100: INK, 200: INK2, 300: INK2, 400: INK3, 500: INK3,
  600: INK3, 700: INK2, 800: INK, 900: INK,
};
const neutralBorder = Object.fromEntries(
  [100, 200, 300, 400, 500, 600, 700, 800].map((step) => [step, LINE]),
);
const blueText = { 100: BLUE_SOFT, 200: BLUE_SOFT, 300: BLUE, 400: BLUE, 500: BLUE, 600: BLUE, 700: BLUE };

export default {
  content: ["./src/**/*.{html,js,svelte,ts}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Pretendard", '"Apple SD Gothic Neo"', '"Malgun Gothic"', "system-ui", "sans-serif"],
      },
      // 글씨 크기 [크기, 줄 높이]: 실제 크기는 src/theme.css 의 --f-... 에 있음
      fontSize: {
        xs: ["var(--f-label)", "1.45"], sm: ["var(--f-body)", "1.5"], base: ["var(--f-body)", "1.5"],
        lg: ["var(--f-section)", "1.5"], xl: ["var(--f-small-title)", "1.45"], "2xl": ["var(--f-title)", "1.4"],
      },
      borderRadius: { DEFAULT: "10px", md: "10px", l: "10px", r: "10px", lg: "16px" },
      boxShadow: { DEFAULT: "none", sm: "none", md: "none", lg: "none" },
      backgroundColor: {
        white: SOFT,
        gray: neutralBackground,
        zinc: { 600: HEAD, 700: BUTTON },
        slate: { 700: HEAD },
        blue: { 50: ROW_HOVER, 100: BLUE_BG, 200: BLUE_BG, 500: BLUE_BUTTON, 600: BLUE_BUTTON, 700: BLUE_HOVER, 900: SELECTED },
        sky: { 50: ROW_HOVER, 500: BLUE_HOVER, 600: BLUE_BUTTON, 700: BLUE_BUTTON, 900: BLUE_BG },
        lime: { 500: BLUE_HOVER, 600: BLUE_BUTTON },
        green: { 100: GREEN_BG, 500: GREEN_BG, 600: GREEN_HOVER, 700: GREEN_HOVER },
        emerald: { 950: GREEN_BG },
        red: { 100: RED_BG, 500: RED_BUTTON, 700: "#bd4250", 800: RED_BG, 900: RED_BG, 950: RED_BG },
        yellow: { 100: AMBER_BG, 200: AMBER_BG, 500: BLUE_BUTTON },
      },
      textColor: {
        white: INK,
        black: INK,
        gray: neutralText,
        zinc: neutralText,
        blue: blueText,
        sky: blueText,
        green: { 300: GREEN, 800: GREEN },
        emerald: { 200: GREEN, 300: GREEN },
        red: { 100: RED, 200: RED, 300: RED, 400: RED, 600: RED, 700: RED, 800: RED },
        yellow: { 100: INK, 200: AMBER, 900: AMBER },
      },
      borderColor: {
        DEFAULT: LINE,
        white: LINE,
        gray: neutralBorder,
        zinc: { 600: LINE, 700: LINE },
        sky: { 300: BLUE, 400: BLUE, 500: BLUE },
        red: { 500: RED_LINE },
        emerald: { 600: GREEN_LINE },
      },
      divideColor: { gray: neutralBorder },
    },
  },
  plugins: [({ addUtilities }) => {
      addUtilities({
        ".btn-primary": { "@apply py-2 px-4 bg-blue-500 text-white font-semibold rounded-lg shadow-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-opacity-75": "" }
      });
    }
  ],
}
