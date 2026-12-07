<script lang="ts">
  import { onMount } from "svelte";
  import * as XLSX from "xlsx-js-style";
  import { rooturl } from "../aqtstore";
  import { CommonCodeCascade } from "./components/common";

  export let pageTitle = "데이터검증2";
  export let displayMode: "row" | "pivot" = "pivot";

  // 작업 목록과 결과 화면이 함께 사용할 로그/API 자료형입니다.
  type Execution = { odate: string | number; jobName: string; execSeq: string | number };
  type RawLog = {
    odate: string | number;
    jobName: string;
    execSeq: string | number;
    serverType: string;
    bizSeCd: string;
    bizSeNm: string | null;
    deptSeNm: string | null;
    tableName: string;
    columnName: string;
    metricValue: string | number | null;
    verifyStatus: string;
  };
  type PivotRow = {
    odate: string;
    bizSeCd: string;
    bizSeNm: string | null;
    deptSeNm: string | null;
    tableName: string;
    columnName: string;
    ASIS: RawLog[];
    TOBE: RawLog[];
  };
  type WidePivotRow = {
    odate: string;
    bizSeCd: string;
    bizSeNm: string | null;
    deptSeNm: string | null;
    tableName: string;
    metrics: Record<string, { ASIS: RawLog[]; TOBE: RawLog[] }>;
  };

  let executions: Execution[] = [];
  let selectedExecution: Execution | null = null;
  let records: RawLog[] = [];
  let departmentCode = "";
  let businessCode = "";
  let loadingHistory = false;
  let loadingRows = false;
  let errorMessage = "";
  let metricFilter = "all";
  let statusFilter: "all" | "success" | "failure" = "all";
  let selectedTables: string[] = [];

  // 실제 테이블에 존재하는 검증 항목만 행으로 만들고 항목명은 동적으로 구성합니다.
  $: pivotRows = createPivotRows(records);
  $: metricNames = [...new Set(pivotRows.map((row) => row.columnName))]
    .sort(compareMetricNames);
  $: wideRows = createWideRows(pivotRows);
  $: visiblePivotRows = pivotRows.filter((row) =>
    (metricFilter === "all" || row.columnName === metricFilter) &&
    (statusFilter === "all" || (metricStatus(row) === "O" ? "success" : "failure") === statusFilter)
  );
  $: visibleWideRows = wideRows.filter((row) => {
    if (statusFilter === "all") return true;
    const columns = metricFilter === "all" ? metricNames : [metricFilter];
    const statuses = columns.map((column) => wideMetricStatus(row, column));
    const isSuccess = metricFilter === "all"
      ? statuses.length > 0 && statuses.every((status) => status === "O")
      : statuses[0] === "O";
    return (isSuccess ? "success" : "failure") === statusFilter;
  });
  $: exportPivotRows = visiblePivotRows.filter((row) => selectedTables.includes(row.tableName));
  $: exportWideRows = visibleWideRows.filter((row) => selectedTables.includes(row.tableName));
  $: visibleTableNames = [...new Set(
    (displayMode === "row" ? visiblePivotRows : visibleWideRows).map((row) => row.tableName)
  )];
  $: selectedVisibleTableCount = visibleTableNames.filter((tableName) => selectedTables.includes(tableName)).length;
  $: allVisibleTablesSelected = visibleTableNames.length > 0 &&
    selectedVisibleTableCount === visibleTableNames.length;
  $: someVisibleTablesSelected = selectedVisibleTableCount > 0 && !allVisibleTablesSelected;

  // 실패한 API 응답은 화면에 표시할 수 있도록 원인을 반환합니다.
  async function readJson<T>(response: Response): Promise<T> {
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || response.statusText);
    return body as T;
  }

  // 고유 작업 실행 목록을 불러와 첫 항목의 결과를 바로 보여줍니다.
  async function loadHistory() {
    loadingHistory = true;
    errorMessage = "";
    try {
      const response = await fetch(`${$rooturl}/dataverification/history`);
      executions = await readJson<Execution[]>(response);
      selectedExecution = executions[0] ?? null;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "데이터 검증 이력 조회에 실패했습니다.";
    } finally {
      loadingHistory = false;
    }
  }

  function selectExecution(execution: Execution) {
    selectedExecution = execution;
    records = [];
    metricFilter = "all";
    selectedTables = [];
    errorMessage = "";
  }

  // 조회 조건은 선택된 업무코드만 서버로 전달합니다.
  async function searchVerification() {
    errorMessage = "";
    if (!selectedExecution) {
      errorMessage = "작업 이력을 선택해 주세요.";
      return;
    }
    if (!departmentCode) {
      errorMessage = "부서명을 선택해 주세요.";
      return;
    }
    records = [];
    loadingRows = true;
    const params = new URLSearchParams({
      odate: String(selectedExecution.odate),
      jobName: selectedExecution.jobName,
      execSeq: String(selectedExecution.execSeq)
    });
    if (businessCode) params.set("bizSeCd", businessCode);
    if (departmentCode) params.set("deptSeCd", departmentCode);
    try {
      const response = await fetch(`${$rooturl}/dataverification?${params.toString()}`);
      records = await readJson<RawLog[]>(response);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "데이터 검증 로그 조회에 실패했습니다.";
    } finally {
      loadingRows = false;
    }
  }

  // 각 테이블과 검증 항목 조합마다 AS-IS/TO-BE 한 행을 만듭니다.
  function createPivotRows(rows: RawLog[]): PivotRow[] {
    const grouped = new Map<string, PivotRow>();
    for (const record of rows) {
      const server = record.serverType.trim().toUpperCase();
      if (server !== "ASIS" && server !== "TOBE") continue;

      const key = `${record.odate}|${record.bizSeCd}|${record.tableName}|${record.columnName}`;
      let row = grouped.get(key);
      if (!row) {
        row = {
          odate: String(record.odate),
          bizSeCd: record.bizSeCd,
          bizSeNm: record.bizSeNm,
          deptSeNm: record.deptSeNm,
          tableName: record.tableName,
          columnName: record.columnName,
          ASIS: [],
          TOBE: []
        };
        grouped.set(key, row);
      }
      row[server].push(record);
    }
    return [...grouped.values()].sort((left, right) =>
      left.bizSeCd.localeCompare(right.bizSeCd) ||
      left.tableName.localeCompare(right.tableName) ||
      compareMetricNames(left.columnName, right.columnName)
    );
  }

  function compareMetricNames(left: string, right: string) {
    return Number(right.toUpperCase() === "ROW_COUNT") - Number(left.toUpperCase() === "ROW_COUNT") ||
      left.localeCompare(right);
  }

  function createWideRows(rows: PivotRow[]): WidePivotRow[] {
    const grouped = new Map<string, WidePivotRow>();
    for (const row of rows) {
      const key = `${row.odate}|${row.bizSeCd}|${row.tableName}`;
      let wideRow = grouped.get(key);
      if (!wideRow) {
        wideRow = {
          odate: row.odate,
          bizSeCd: row.bizSeCd,
          bizSeNm: row.bizSeNm,
          deptSeNm: row.deptSeNm,
          tableName: row.tableName,
          metrics: {}
        };
        grouped.set(key, wideRow);
      }
      wideRow.metrics[row.columnName] = { ASIS: row.ASIS, TOBE: row.TOBE };
    }
    return [...grouped.values()];
  }

  function wideMetricStatus(row: WidePivotRow, column: string) {
    const pair = row.metrics[column] || { ASIS: [], TOBE: [] };
    return metricStatus(pair);
  }

  // 양쪽 로그가 각각 하나씩 있고 값과 검증 상태가 모두 일치해야 정상(O)입니다.
  function metricStatus(row: Pick<PivotRow, "ASIS" | "TOBE">) {
    if (row.ASIS.length !== 1 || row.TOBE.length !== 1) return "X";
    const [asis] = row.ASIS;
    const [tobe] = row.TOBE;
    return sameMetric(asis.metricValue, tobe.metricValue) &&
      asis.verifyStatus.trim().toUpperCase() === "SUCCESS" &&
      tobe.verifyStatus.trim().toUpperCase() === "SUCCESS"
      ? "O"
      : "X";
  }

  function metricTotalStatus(column: string, rows = visibleWideRows) {
    return rows.length && rows.every((row) => wideMetricStatus(row, column) === "O") ? "O" : "X";
  }

  function isFirstTableRow(rows: PivotRow[], index: number) {
    return index === 0 ||
      rows[index - 1].bizSeCd !== rows[index].bizSeCd ||
      rows[index - 1].tableName !== rows[index].tableName;
  }

  function tableRowSpan(rows: PivotRow[], index: number) {
    let span = 1;
    while (
      index + span < rows.length &&
      rows[index + span].bizSeCd === rows[index].bizSeCd &&
      rows[index + span].tableName === rows[index].tableName
    ) {
      span += 1;
    }
    return span;
  }

  function toggleTableSelection(tableName: string, checked: boolean) {
    selectedTables = checked
      ? [...new Set([...selectedTables, tableName])]
      : selectedTables.filter((name) => name !== tableName);
  }

  function toggleVisibleTableSelection(checked: boolean) {
    selectedTables = checked
      ? [...new Set([...selectedTables, ...visibleTableNames])]
      : selectedTables.filter((name) => !visibleTableNames.includes(name));
  }

  // 숫자 지표는 숫자로 비교하고 문자열 지표는 원문으로 비교합니다.
  function sameMetric(left: RawLog["metricValue"] | undefined, right: RawLog["metricValue"] | undefined) {
    if (left == null || right == null) return left === right;
    const leftNumber = Number(left);
    const rightNumber = Number(right);
    if (String(left).trim() && String(right).trim() &&
        Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
      return leftNumber === rightNumber;
    }
    return String(left) === String(right);
  }

  // 행수 지표에만 한글 별칭을 사용하고 나머지는 원본 컬럼명을 보존합니다.
  function metricLabel(column: string) {
    return column.toUpperCase() === "ROW_COUNT" ? "건수" : column;
  }

  function metricHeaderLabel(column: string) {
    if (column.toUpperCase() === "ROW_COUNT") return metricLabel(column);
    const columnIndex = metricNames
      .filter((name) => name.toUpperCase() !== "ROW_COUNT")
      .indexOf(column);
    const sequence = columnIndex >= 0 ? columnIndex + 1 : 1;
    //return `col${sequence}-sum(${column})`;
    return `${column}-sum`;
  }

  // 8자리 일자를 읽기 쉬운 날짜 형식으로 출력합니다.
  function displayDate(value: string | number) {
    const digits = String(value).replaceAll("-", "");
    return /^\d{8}$/.test(digits)
      ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
      : String(value);
  }

  // 지표에 중복 로그가 있으면 모든 원본 값을 표시합니다.
  function displayValues(values: RawLog[]) {
    return values.map((record) => record.metricValue ?? "-").join(", ");
  }

  // 현재 화면에 보이는 피벗의 숫자값을 서버/지표별로 합산합니다.
  function metricTotal(column: string, server: "ASIS" | "TOBE", rows = visibleWideRows) {
    const values = rows.flatMap((row) =>
      (row.metrics[column]?.[server] || []).map((record) => record.metricValue)
    );
    if (!values.length || values.some((value) => value == null || String(value).trim() === "" || !Number.isFinite(Number(value)))) {
      return "-";
    }
    return values.reduce<number>((sum, value) => sum + Number(value), 0).toLocaleString();
  }

  function downloadExcel() {
    const exportRows = [...exportPivotRows];
    const selectedWideRows = [...exportWideRows];
    if (!selectedExecution || !(displayMode === "row" ? exportRows.length : selectedWideRows.length)) return;

    try {
      let worksheet: XLSX.WorkSheet;
      let bodyRowCount: number;
      let totalRowCount: number;
      if (displayMode === "row") {
        const header = ["부서명", "업무코드", "테이블명", "검증 항목", "as-is", "to-be", "상태"];
        const rows = exportRows.map((row) => [
          row.deptSeNm ?? "-",
          row.bizSeNm ?? row.bizSeCd,
          row.tableName,
          metricHeaderLabel(row.columnName),
          displayValues(row.ASIS),
          displayValues(row.TOBE),
          metricStatus(row)
        ]);
        worksheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
        bodyRowCount = rows.length;
        totalRowCount = 0;
      } else {
        const header = ["부서명", "업무코드", "테이블명", ...metricNames.flatMap((column) => [metricHeaderLabel(column), "", ""])];
        const subHeader = ["", "", "", ...metricNames.flatMap(() => ["as-is", "to-be", "상태"])];
        const rows = selectedWideRows.map((row) => [
          row.deptSeNm ?? "-",
          row.bizSeNm ?? row.bizSeCd,
          row.tableName,
          ...metricNames.flatMap((column) => [
            displayValues(row.metrics[column]?.ASIS || []),
            displayValues(row.metrics[column]?.TOBE || []),
            wideMetricStatus(row, column)
          ])
        ]);
        const totals = [
          "전체 합계",
          "",
          "",
          ...metricNames.flatMap((column) => [
            metricTotal(column, "ASIS", selectedWideRows),
            metricTotal(column, "TOBE", selectedWideRows),
            metricTotalStatus(column, selectedWideRows)
          ])
        ];
        worksheet = XLSX.utils.aoa_to_sheet([header, subHeader, ...rows, totals]);
        worksheet["!merges"] = [
          { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
          { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
          { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
          ...metricNames.map((_, index) => ({
            s: { r: 0, c: 3 + index * 3 },
            e: { r: 0, c: 5 + index * 3 }
          }))
        ];
        bodyRowCount = rows.length;
        totalRowCount = 1;
      }
      const border = {
        top: { style: "thin", color: { rgb: "B7BEC8" } },
        bottom: { style: "thin", color: { rgb: "B7BEC8" } },
        left: { style: "thin", color: { rgb: "B7BEC8" } },
        right: { style: "thin", color: { rgb: "B7BEC8" } }
      };
      const headerStyle = {
        fill: { fgColor: { rgb: "D1D5DB" } },
        font: { bold: true, color: { rgb: "1F2937" } },
        alignment: { horizontal: "center", vertical: "center" },
        border
      };
      const totalStyle = {
        fill: { fgColor: { rgb: "D1D5DB" } },
        font: { bold: true, color: { rgb: "1F2937" } },
        alignment: { vertical: "center" },
        border
      };
      const firstTotalRowIndex = displayMode === "row" ? -1 : 2 + bodyRowCount;
      const columnCount = displayMode === "row" ? 7 : 3 + metricNames.length * 3;
      for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
        for (const rowIndex of (displayMode === "row" ? [0] : [0, 1])) {
          const headerAddress = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
          if (worksheet[headerAddress]) worksheet[headerAddress].s = headerStyle;
        }
        for (let rowIndex = firstTotalRowIndex; rowIndex < firstTotalRowIndex + totalRowCount; rowIndex += 1) {
          const totalAddress = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
          if (worksheet[totalAddress]) worksheet[totalAddress].s = totalStyle;
        }
      }
      for (let rowIndex = displayMode === "row" ? 1 : 2; rowIndex < (displayMode === "row" ? 1 + bodyRowCount : firstTotalRowIndex); rowIndex += 1) {
        for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
          const address = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
          if (!worksheet[address]) continue;
          worksheet[address].s = {
            alignment: { vertical: "center", horizontal: displayMode === "row"
              ? columnIndex < 4 ? "left" : columnIndex === 6 ? "center" : "right"
              : columnIndex < 3 ? "left" : (columnIndex - 3) % 3 === 2 ? "center" : "right" },
            border
          };
        }
      }
      const statusColumns = displayMode === "row" ? [6] : metricNames.map((_, index) => 5 + index * 3);
      for (const statusColumn of statusColumns) {
        const startRow = displayMode === "row" ? 1 : 2;
        const endRow = displayMode === "row" ? bodyRowCount : firstTotalRowIndex + totalRowCount - 1;
        for (let rowIndex = startRow; rowIndex <= endRow; rowIndex += 1) {
          const address = XLSX.utils.encode_cell({ r: rowIndex, c: statusColumn });
          if (!worksheet[address]) continue;
          worksheet[address].s = {
            ...worksheet[address].s,
            alignment: { horizontal: "center", vertical: "center" },
            font: {
              bold: displayMode === "pivot" && rowIndex === endRow,
              color: { rgb: worksheet[address].v === "O" ? "15803D" : "B91C1C" }
            }
          };
        }
      }
      worksheet["!cols"] = displayMode === "row"
        ? [{ wch: 22 }, { wch: 18 }, { wch: 30 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 10 }]
        : [{ wch: 22 }, { wch: 18 }, { wch: 30 }, ...metricNames.flatMap(() => [{ wch: 16 }, { wch: 16 }, { wch: 10 }])];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "검증 결과");
      const filterLabel = { all: "전체", success: "성공", failure: "실패" }[statusFilter];
      const metricFilterLabel = metricFilter === "all" ? "전체컬럼" : metricLabel(metricFilter);
      const filename = `${displayDate(selectedExecution.odate)}_${selectedExecution.jobName}_${selectedExecution.execSeq}차_${selectedTables.length}개테이블_${metricFilterLabel}_${filterLabel}_데이터검증.xlsx`
        .replace(/[<>:"/\\|?*]/g, "_");
      XLSX.writeFile(workbook, filename);
    } catch (error) {
      errorMessage = error instanceof Error
        ? `엑셀 다운로드에 실패했습니다: ${error.message}`
        : "엑셀 다운로드에 실패했습니다.";
    }
  }

  onMount(loadHistory);
</script>

<div class="mx-auto w-10/12 p-3">
  <!-- 기존 데이터 화면처럼 왼쪽에서 작업을 고르고 오른쪽에서 상세 결과를 확인합니다. -->
  <div class="flex flex-col gap-3 lg:flex-row">
    <aside class="w-full shrink-0 rounded-lg bg-gray-700 p-3 text-white lg:w-1/4">
      <h1 class="mb-3 rounded bg-lime-600 px-3 py-2 text-lg font-semibold">{pageTitle} - 작업 이력</h1>
      <div class="grid grid-cols-[1fr_1.5fr_0.6fr] border border-zinc-600 bg-zinc-600 text-center">
        <span class="border-r border-zinc-700 p-2">일자</span>
        <span class="border-r border-zinc-700 p-2">작업명</span>
        <span class="p-2">차수</span>
      </div>
      {#if loadingHistory}
        <p class="p-4 text-center text-gray-300">작업 이력 조회 중...</p>
      {:else if executions.length}
        <div class="max-h-[70vh] overflow-auto">
          {#each executions as execution}
            <button
              type="button"
              class="grid w-full grid-cols-[1fr_1.5fr_0.6fr] border-x border-b border-zinc-600 text-left hover:bg-gray-600 {selectedExecution === execution ? 'bg-gray-600 text-yellow-100' : 'bg-gray-800 text-white'}"
              on:click={() => selectExecution(execution)}
            >
              <span class="border-r border-zinc-600 p-2 text-center">{displayDate(execution.odate)}</span>
              <span class="break-all border-r border-zinc-600 p-2">{execution.jobName}</span>
              <span class="p-2 text-center">{execution.execSeq}</span>
            </button>
          {/each}
        </div>
      {:else}
        <p class="p-4 text-center text-gray-300">조회된 작업 이력이 없습니다.</p>
      {/if}
    </aside>

    <!-- 선택한 실행 조건과 피벗 표를 오른쪽 영역에 표시합니다. -->
    <section class="min-w-0 flex-1 rounded-lg bg-gray-700 p-3">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2 border-b-2 border-gray-500 pb-3 text-yellow-100">
        <h2 class="text-xl font-semibold">데이터 검증 결과</h2>
        {#if selectedExecution}
          <p>{displayDate(selectedExecution.odate)} · {selectedExecution.jobName} · {selectedExecution.execSeq}차</p>
        {/if}
      </div>
      {#if errorMessage}
        <p class="mb-3 text-red-200" role="alert">{errorMessage}</p>
      {/if}
      <div class="overflow-auto rounded-lg bg-gray-800 p-2">
        <form
          class="mb-3 grid grid-cols-1 items-end gap-3 border-b border-gray-600 pb-3 sm:w-fit sm:max-w-full sm:grid-cols-[minmax(0,1fr)_auto]"
          on:submit|preventDefault={searchVerification}
        >
          <div class="w-full min-w-0 max-w-xl">
            <CommonCodeCascade
              parentCategory="divCd"
              childCategory="bizDiv"
              parentLabel="부서명"
              childLabel="업무코드 *"
              parentPlaceholder="부서 선택"
              childPlaceholder="업무코드 선택"
              bind:parentValue={departmentCode}
              bind:childValue={businessCode}
            />
          </div>
          <button
            type="submit"
            class="min-h-10 rounded-md bg-sky-600 px-6 py-2 font-semibold text-white shadow-sm transition hover:bg-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-300 disabled:cursor-not-allowed disabled:bg-gray-600 disabled:text-gray-300"
            disabled={loadingRows || !selectedExecution}
          >조회</button>
        </form>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-4">
            <label class="flex items-center gap-2 text-sm text-gray-100">
              <span>{displayMode === "row" ? "검증 항목" : "컬럼"}</span>
              <select
                class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white focus:border-sky-400 focus:outline-none"
                bind:value={metricFilter}
                disabled={loadingRows || !metricNames.length}
                aria-label="검증 기준 컬럼"
              >
                <option value="all">전체</option>
                {#each metricNames as column}
                  <option value={column}>{metricHeaderLabel(column)}</option>
                {/each}
              </select>
            </label>
            <fieldset class="flex flex-wrap items-center gap-3 text-sm text-gray-100" aria-label="검증 결과 필터">
              <legend class="sr-only">검증 결과 필터</legend>
              {#each [{ value: "all", label: "전체" }, { value: "success", label: "성공" }, { value: "failure", label: "실패" }] as option}
                <label class="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    class="accent-sky-400"
                    type="radio"
                    name="verification-status-filter"
                    value={option.value}
                    bind:group={statusFilter}
                  />
                  <span>{option.label}</span>
                </label>
              {/each}
            </fieldset>
          </div>
          <button
            type="button"
            class="rounded bg-gray-500 px-4 py-2 text-yellow-100 hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
            on:click={downloadExcel}
            disabled={loadingRows || !(displayMode === "row" ? exportPivotRows.length : exportWideRows.length)}
          >엑셀 다운로드{selectedTables.length ? ` (${selectedTables.length}개 테이블 선택)` : ""}</button>
        </div>
        <table class="w-max min-w-full border-collapse whitespace-nowrap text-white">
          <thead>
            {#if displayMode === "row"}
              <tr>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">
                  <input
                    type="checkbox"
                    class="accent-sky-400"
                    aria-label="현재 조회 결과 테이블 전체 선택"
                    title="현재 조회 결과 테이블 전체 선택"
                    checked={allVisibleTablesSelected}
                    indeterminate={someVisibleTablesSelected}
                    disabled={!visibleTableNames.length}
                    on:change={(event) => toggleVisibleTableSelection(event.currentTarget.checked)}
                  />
                </th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">부서명</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">업무코드</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">테이블명</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">검증 항목</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">as-is</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">to-be</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center">상태</th>
              </tr>
            {:else}
              <tr>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center" rowspan="2">
                  <input
                    type="checkbox"
                    class="accent-sky-400"
                    aria-label="현재 조회 결과 테이블 전체 선택"
                    title="현재 조회 결과 테이블 전체 선택"
                    checked={allVisibleTablesSelected}
                    indeterminate={someVisibleTablesSelected}
                    disabled={!visibleTableNames.length}
                    on:change={(event) => toggleVisibleTableSelection(event.currentTarget.checked)}
                  />
                </th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center" rowspan="2">부서명</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center" rowspan="2">업무코드</th>
                <th class="border border-gray-500 bg-zinc-600 p-2 text-center" rowspan="2">테이블명</th>
                {#each metricNames as column}
                  <th class="border border-gray-500 bg-zinc-600 p-2 text-center" colspan="3">{metricHeaderLabel(column)}</th>
                {/each}
              </tr>
              <tr>
                {#each metricNames as column}
                  <th class="border border-gray-500 bg-zinc-600 p-2 text-center">as-is</th>
                  <th class="border border-gray-500 bg-zinc-600 p-2 text-center">to-be</th>
                  <th class="border border-gray-500 bg-zinc-600 p-2 text-center">상태</th>
                {/each}
              </tr>
            {/if}
          </thead>
          <tbody>
            {#if loadingRows}
              <tr><td class="border border-gray-600 p-4 text-center" colspan={displayMode === "row" ? 8 : 4 + metricNames.length * 3}>조회 중...</td></tr>
            {:else if displayMode === "row" && visiblePivotRows.length}
              {#each visiblePivotRows as row, index}
                <tr class="hover:bg-gray-700">
                  {#if isFirstTableRow(visiblePivotRows, index)}
                    <td class="border border-gray-600 bg-gray-800 p-2 text-center align-middle" rowspan={tableRowSpan(visiblePivotRows, index)}>
                      <input
                        type="checkbox"
                        class="accent-sky-400"
                        aria-label="{row.tableName} 테이블 엑셀 다운로드 선택"
                        checked={selectedTables.includes(row.tableName)}
                        on:change={(event) => toggleTableSelection(row.tableName, event.currentTarget.checked)}
                      />
                    </td>
                    <td class="border border-gray-600 bg-gray-800 p-2 align-middle" rowspan={tableRowSpan(visiblePivotRows, index)}>{row.deptSeNm ?? "-"}</td>
                      <td class="border border-gray-600 bg-gray-800 p-2 align-middle" rowspan={tableRowSpan(visiblePivotRows, index)}>{row.bizSeNm ?? row.bizSeCd}</td>
                      <td class="border border-gray-600 bg-gray-800 p-2 align-middle" rowspan={tableRowSpan(visiblePivotRows, index)}>{row.tableName}</td>
                  {/if}
                  <td class="border border-gray-600 p-2">{metricHeaderLabel(row.columnName)}</td>
                  <td class="border border-gray-600 p-2 text-right">{displayValues(row.ASIS)}</td>
                  <td class="border border-gray-600 p-2 text-right">{displayValues(row.TOBE)}</td>
                  <td class="border border-gray-600 p-2 text-center {metricStatus(row) === 'O' ? 'text-green-300' : 'text-red-300'}">{metricStatus(row)}</td>
                </tr>
              {/each}
            {:else if displayMode === "pivot" && visibleWideRows.length}
              {#each visibleWideRows as row}
                <tr class="hover:bg-gray-700">
                  <td class="border border-gray-600 p-2 text-center">
                    <input
                      type="checkbox"
                      class="accent-sky-400"
                      aria-label="{row.tableName} 테이블 엑셀 다운로드 선택"
                      checked={selectedTables.includes(row.tableName)}
                      on:change={(event) => toggleTableSelection(row.tableName, event.currentTarget.checked)}
                    />
                  </td>
                  <td class="border border-gray-600 bg-gray-800 p-2">{row.deptSeNm ?? "-"}</td>
                  <td class="border border-gray-600 bg-gray-800 p-2">{row.bizSeNm ?? row.bizSeCd}</td>
                  <td class="border border-gray-600 bg-gray-800 p-2">{row.tableName}</td>
                  {#each metricNames as column}
                    <td class="border border-gray-600 p-2 text-right">{displayValues(row.metrics[column]?.ASIS || [])}</td>
                    <td class="border border-gray-600 p-2 text-right">{displayValues(row.metrics[column]?.TOBE || [])}</td>
                    <td class="border border-gray-600 p-2 text-center {wideMetricStatus(row, column) === 'O' ? 'text-green-300' : 'text-red-300'}">{wideMetricStatus(row, column)}</td>
                  {/each}
                </tr>
              {/each}
            {:else}
              <tr><td class="border border-gray-600 p-4 text-center text-gray-300" colspan={displayMode === "row" ? 8 : 4 + metricNames.length * 3}>
                {pivotRows.length ? "선택한 조건에 해당하는 데이터가 없습니다." : "선택한 작업의 데이터가 없습니다."}
              </td></tr>
            {/if}
          </tbody>
          {#if displayMode === "pivot" && visibleWideRows.length}
            <tfoot>
              <tr class="bg-zinc-600 font-semibold">
                <td class="border border-gray-600 p-2 text-center" colspan="4">전체 합계</td>
                {#each metricNames as column}
                  <td class="border border-gray-600 p-2 text-right">{metricTotal(column, "ASIS")}</td>
                  <td class="border border-gray-600 p-2 text-right">{metricTotal(column, "TOBE")}</td>
                  <td class="border border-gray-600 p-2 text-center {metricTotalStatus(column) === 'O' ? 'text-green-300' : 'text-red-300'}">{metricTotalStatus(column)}</td>
                {/each}
              </tr>
            </tfoot>
          {/if}
        </table>
      </div>
    </section>
  </div>
</div>
