// =============================================================
// menus.ts — 상단 메뉴 목록 (PC 메뉴와 휴대폰 메뉴가 함께 사용)
//   메뉴를 추가하거나 이름·순서를 바꿀 때는 이 파일의 menus 만 고치면 됩니다.
//   group 을 적으면 하위 메뉴에 그룹 제목이 나옵니다. 같은 그룹은 이어서 적어 주세요.
//   아직 화면이 없는 메뉴는 PreparingPage(준비 중)로 연결해 둡니다.
//   pages 가 1개면 누르면 바로 그 화면으로 가고, 2개 이상이면 하위 메뉴가 펼쳐집니다.
// =============================================================
import type { Component } from "svelte";
import DashBoard from "./lib/DashBoard.svelte";
import TestComposit from "./lib/TestComposit.svelte";
import PerformComposit from "./lib/PerformComposit.svelte";
import LoadDataVerifyResult from "./lib/LoadDataVerifyResult.svelte";
import TransferHistory from "./lib/TransferHistory.svelte";
import DependencyTrace from "./lib/DependencyTrace.svelte";
import SourceMenuSummary from "./lib/SourceMenuSummary.svelte";
import DataVerification from "./lib/DataVerification.svelte";
import FileVerification from "./lib/FileVerification.svelte";
import BatchJobManagement from "./lib/BatchJobManagement.svelte";
import BatchChainList from "./lib/BatchChainList.svelte";
import BatchChainFlow from "./lib/BatchChainFlow.svelte";
import BatchChainNeighbor from "./lib/BatchChainNeighbor.svelte";
import BatchInOutFlow from "./lib/BatchInOutFlow.svelte";
import TransformBoard from "./lib/TransformBoard.svelte";
import UserUploadManagement from "./lib/UserUploadManagement.svelte";
import PerformUploadManagement from "./lib/PerformUploadManagement.svelte";
import LoadDataUploadManagement from "./lib/LoadDataUploadManagement.svelte";
import ScenarioUploadManagement from "./lib/ScenarioUploadManagement.svelte";
import CommonCodeManagement from "./lib/CommonCodeManagement.svelte";
import EnvCodeManagement from "./lib/EnvCodeManagement.svelte";
import ParserRuleManagement from "./lib/ParserRuleManagement.svelte";
import CommonCodeComponentExample from "./lib/CommonCodeComponentExample.svelte";
import ScriptExecution from "./lib/ScriptExecution.svelte";
import ExecScriptManagement from "./lib/ExecScriptManagement.svelte";
import ScriptRunHistory from "./lib/ScriptRunHistory.svelte";
import ServiceLog from "./lib/ServiceLog.svelte";
import PreparingPage from "./lib/PreparingPage.svelte";

/** 화면 1개. batchJobView: 배치작업 화면에서 처음 보여줄 탭, group: 하위 메뉴의 그룹 제목 */
export type MenuPage = { label: string; component: Component<any>; batchJobView?: "list" | "history"; group?: string };
/** 상단 메뉴 1칸. adminOnly: 관리자에게만 보임 */
export type Menu = { label: string; pages: MenuPage[]; adminOnly?: boolean };

// 홈은 메뉴에 없고, 왼쪽 위 T&T Board 로고를 누르면 열립니다. (App.svelte)
export const homePage: MenuPage = { label: "홈", component: DashBoard };
export const sourceTracePage: MenuPage = { label: "소스분석", component: DependencyTrace };

export const menus: Menu[] = [
  { label: "통합테스트", pages: [{ label: "통합테스트", component: TestComposit }] },
  { label: "성능", pages: [{ label: "성능", component: PerformComposit }] },
  {
    label: "파일이관",
    pages: [
      { label: "이관결과", component: LoadDataVerifyResult },
      { label: "이관이력", component: TransferHistory },
    ],
  },
  {
    label: "배치작업",
    pages: [
      { label: "배치작업목록", component: BatchJobManagement, batchJobView: "list" },
      { label: "배치작업이력", component: BatchJobManagement, batchJobView: "history" },
      { label: "배치체인", component: BatchChainList },
      { label: "배치선후행", component: BatchChainNeighbor },
      { label: "배치체인 In/Out 파일흐름", component: BatchChainFlow },
      { label: "배치별 In/Out 파일목록", component: BatchInOutFlow },
    ],
  },
  {
    label: "배치결과검증",
    pages: [
      { label: "디비검증", component: DataVerification },
      { label: "파일검증", component: FileVerification },
    ],
  },
  { label: "이행", pages: [{ label: "이행", component: TransformBoard }] },
  { label: "분석", pages: [sourceTracePage, { label: "소스 통계", component: SourceMenuSummary }] },
  {
    label: "관리자",
    adminOnly: true,
    pages: [
      { group: "사용자 · 로그", label: "사용자 관리", component: UserUploadManagement },
      { group: "사용자 · 로그", label: "서비스 로그", component: ServiceLog },
      { group: "데이터", label: "성능 Data 관리", component: PerformUploadManagement },
      { group: "데이터", label: "Data 검증 관리", component: LoadDataUploadManagement },
      { group: "데이터", label: "시나리오 관리", component: ScenarioUploadManagement },
      { group: "코드", label: "공통 코드 관리", component: CommonCodeManagement },
      { group: "코드", label: "환경변수 코드 관리", component: EnvCodeManagement },
      { group: "코드", label: "코드 분석룰 관리", component: ParserRuleManagement },
      { group: "코드", label: "공통 코드 연동 예제", component: CommonCodeComponentExample },
      { group: "스크립트", label: "스크립트 실행", component: ScriptExecution },
      { group: "스크립트", label: "스크립트 실행 관리", component: ExecScriptManagement },
      { group: "스크립트", label: "스크립트 실행 이력", component: ScriptRunHistory },
    ],
  },
];

/** 이 화면 바로 위에 그룹 제목을 보여줄지: 그룹이 있고, 바로 앞 화면과 그룹이 다를 때 */
export function isGroupStart(pages: MenuPage[], index: number): boolean {
  const group = pages[index].group;
  if (!group) return false;
  return group !== pages[index - 1]?.group;
}
