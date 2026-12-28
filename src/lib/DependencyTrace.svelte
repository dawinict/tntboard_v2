<script lang="ts">
  import { createEventDispatcher, tick } from "svelte";
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import * as XLSX from "xlsx-js-style";
  import { CommonCodeCascade } from "./components/common";
  import SourceTransferStatusModal from "./components/SourceTransferStatusModal.svelte";
  import SourceFileContentModal from "./components/SourceFileContentModal.svelte";

  export let initialSearch: { deptSeCd: string; bizSeCd: string; jobId: string } | null = null;
  const dispatch = createEventDispatcher<{ initialSearchConsumed: void }>();

  type Direction = "top-down" | "bottom-up" | "content-search" | "file-search";
  type ServerPair = { srcServer: string; tgtServer: string };
  type BusinessCode = { code_id: string; code_nm: string };
  type ReferenceType = { refType: string };
  type TopDownRow = {
    depth: number;
    node_seq: number;
    parent_node_id: number | string | null;
    node_id: number | string;
    root_id: number | string;
    has_child_flag: "Y" | "N";
    root_file_name: string;
    root_biz_se_cd: string;
    root_biz_se_nm: string | null;
    root_dept_nm: string | null;
    parent_log_id: number | string;
    parent_file_name: string;
    parent_file_ext: string;
    current_target: string;
    current_target_type: string;
    sort_path: string;
    parent_sort_path: string | null;
  };
  type TopDownPageResponse = {
    rows: TopDownRow[];
    rootCount: number;
    hasNextPage: boolean;
    nextAfterRootId: string | null;
  };
  type TopDownPageQuery = {
    fileName: string;
    refType: string;
    bizSeCd: string;
    deptSeCd: string;
    srcServer?: string;
    tgtServer?: string;
  };
  type BottomUpRow = {
    biz_se_cd: string;
    biz_se_nm: string | null;
    dept_se_nm: string | null;
    db_table: string;
    sql_file: string | null;
    program_file: string | null;
    program_log_id: number | string | null;
    scheduler_file: string | null;
  };
  type ContentMatchRow = {
    log_id: number | string;
    biz_se_cd: string;
    biz_se_nm: string | null;
    dept_se_nm: string | null;
    file_name: string;
    file_path: string;
    file_ext: string;
    src_server: string;
    tgt_server: string;
    line_count: number | null;
    file_size: number | string | null;
    synced_at: string | null;
    content_preview: string | null;
  };
  type FileSearchRow = {
    log_id: number | string;
    biz_se_cd: string;
    dept_se_nm: string | null;
    file_name: string;
    file_path: string;
    file_ext: string;
    line_count: number | null;
    file_size: number | string | null;
    synced_at: string | null;
  };
  let direction: Direction = "top-down";
  let businessCodes: BusinessCode[] = [];
  let selectedBusinessCode = "";
  let selectedDepartmentCode = "";
  let shellFile = "";
  let referenceTypes: ReferenceType[] = [];
  let selectedRefType = "";
  let serverPairs: ServerPair[] = [];
  let selectedServerPair = "";
  let targetName = "";
  let contentFileName = "";
  let contentKeyword = "";
  let fileNameSearch = "";
  let topDownRows: TopDownRow[] = [];
  let topDownPageStarts = ["0"];
  let topDownPageIndex = 0;
  let topDownPageRootCount = 0;
  let topDownHasNextPage = false;
  let topDownNextCursor: string | null = null;
  let topDownPageQuery: TopDownPageQuery | null = null;
  let expandedNodeIds = new Set<string>();
  let selectedRootIds: string[] = [];
  let bottomUpRows: BottomUpRow[] = [];
  let contentRows: ContentMatchRow[] = [];
  let selectedContentLogIds: string[] = [];
  let fileSearchRows: FileSearchRow[] = [];
  let selectedFileSearchLogIds: string[] = [];
  let showTransferStatus = false;
  let showFileContent = false;
  let showFileContentBottomUpRow = false;
  let selectedFileLogId: number | string | null = null;
  let selectedFileName = "";
  let selectedFileExt = "";
  let loading = false;
  let exportingTopDown = false;
  let loadingServerPairs = false;
  let hasSearched = false;
  let errorMessage = "";
  $: selectedPair = serverPairs.find(
    (pair) => `${pair.srcServer}\u0000${pair.tgtServer}` === selectedServerPair
  );
  $: topDownRowsByPath = new Map(topDownRows.map((row) => [rowPathKey(row), row]));
  $: visibleTopDownRows = topDownRows.filter((row) => {
    if (selectedRefType) return true;
    let parentPath = row.parent_sort_path;
    while (parentPath !== null) {
      const parentKey = `${row.root_id}:${parentPath}`;
      if (!expandedNodeIds.has(parentKey)) return false;
      parentPath = topDownRowsByPath.get(parentKey)?.parent_sort_path ?? null;
    }
    return true;
  });
  $: rootGroups = [
    ...new Map(
      topDownRows
        .filter((row) => row.parent_node_id === null)
        .map((row) => [String(row.root_id), { id: String(row.root_id), fileName: row.root_file_name }])
    ).values()
  ];
  $: allRootsSelected = rootGroups.length > 0 &&
    rootGroups.every((root) => selectedRootIds.includes(root.id));
  $: someRootsSelected = rootGroups.some((root) => selectedRootIds.includes(root.id)) &&
    !allRootsSelected;
  $: allContentRowsSelected = contentRows.length > 0 &&
    contentRows.every((row) => selectedContentLogIds.includes(String(row.log_id)));
  $: someContentRowsSelected = contentRows.some((row) =>
    selectedContentLogIds.includes(String(row.log_id))
  ) && !allContentRowsSelected;
  $: allFileSearchRowsSelected = fileSearchRows.length > 0 &&
    fileSearchRows.every((row) => selectedFileSearchLogIds.includes(String(row.log_id)));
  $: someFileSearchRowsSelected = fileSearchRows.some((row) =>
    selectedFileSearchLogIds.includes(String(row.log_id))
  ) && !allFileSearchRowsSelected;

  function changeDirection(nextDirection: Direction) {
    if (direction === "file-search" && nextDirection !== "file-search") {
      fileNameSearch = "";
    }
    direction = nextDirection;
    selectedDepartmentCode = "";
    selectedBusinessCode = "";
    selectedRefType = "";
    hasSearched = false;
    errorMessage = "";
    topDownRows = [];
    topDownPageStarts = ["0"];
    topDownPageIndex = 0;
    topDownPageRootCount = 0;
    topDownHasNextPage = false;
    topDownNextCursor = null;
    topDownPageQuery = null;
    bottomUpRows = [];
    contentRows = [];
    selectedContentLogIds = [];
    fileSearchRows = [];
    selectedFileSearchLogIds = [];
    expandedNodeIds = new Set();
    selectedRootIds = [];
  }

  function toggleFileSearchRowSelection(logId: number | string, checked: boolean) {
    const key = String(logId);
    selectedFileSearchLogIds = checked
      ? [...new Set([...selectedFileSearchLogIds, key])]
      : selectedFileSearchLogIds.filter((selectedId) => selectedId !== key);
  }

  function toggleAllFileSearchRows(checked: boolean) {
    selectedFileSearchLogIds = checked
      ? fileSearchRows.map((row) => String(row.log_id))
      : [];
  }

  async function loadServerPairs() {
    loadingServerPairs = true;
    errorMessage = "";
    try {
      const response = await fetch(`${$rooturl}/dependencytrace/servers`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      serverPairs = body as ServerPair[];
      if (!serverPairs.length) {
        errorMessage = "조회 가능한 AS-IS/TO-BE 서버 조합이 없습니다.";
        return;
      }
      if (!initialSearch) {
        selectedServerPair = `${serverPairs[0].srcServer}\u0000${serverPairs[0].tgtServer}`;
      }
    } catch (error) {
      errorMessage = error instanceof Error
        ? error.message
        : "서버 조합 목록 조회에 실패했습니다.";
    } finally {
      loadingServerPairs = false;
    }
  }

  async function loadReferenceTypes() {
    try {
      const response = await fetch(`${$rooturl}/dependencytrace/ref-types`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      referenceTypes = body as ReferenceType[];
    } catch (error) {
      errorMessage = error instanceof Error
        ? error.message
        : "참조 타입 목록 조회에 실패했습니다.";
    }
  }

  async function loadBusinessCodes() {
    try {
      const response = await fetch(`${$rooturl}/comcode`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      businessCodes = (body as (BusinessCode & { parent_cd: string; use_yn: string })[])
        .filter((code) => code.parent_cd === "bizDiv" && code.use_yn === "Y");
    } catch (error) {
      errorMessage = error instanceof Error
        ? error.message
        : "업무코드 목록 조회에 실패했습니다.";
    }
  }

  function toggleNode(sortPath: string) {
    const nextExpandedNodeIds = new Set(expandedNodeIds);
    if (nextExpandedNodeIds.has(sortPath)) nextExpandedNodeIds.delete(sortPath);
    else nextExpandedNodeIds.add(sortPath);
    expandedNodeIds = nextExpandedNodeIds;
  }

  function showCallerFileContent(row: TopDownRow) {
    selectedFileLogId = row.parent_log_id;
    selectedFileName = row.parent_file_name;
    selectedFileExt = row.parent_file_ext;
    showFileContent = true;
  }

  function showCallerFileContentBottomUpRow(row: BottomUpRow) {
  if (!row.program_file || !row.program_log_id) return;

  const ext = row.program_file.includes(".")
    ? row.program_file.split(".").pop() ?? ""
    : "";

  selectedFileLogId = row.program_log_id;
  selectedFileName = row.program_file;
  selectedFileExt = ext;
  showFileContentBottomUpRow = true;
}

  function showFileSearchContent(row: FileSearchRow) {
    selectedFileLogId = row.log_id;
    selectedFileName = row.file_name;
    selectedFileExt = row.file_ext;
    showFileContentBottomUpRow = true;
  }

  function businessCodeName(codeId: string) {
    return businessCodes.find((code) => code.code_id === codeId)?.code_nm ?? codeId;
  }

  function rowPathKey(row: TopDownRow) {
    return `${row.root_id}:${row.sort_path}`;
  }

  function toggleRootSelection(rootId: number | string, checked: boolean) {
    const key = String(rootId);
    selectedRootIds = checked
      ? [...new Set([...selectedRootIds, key])]
      : selectedRootIds.filter((id) => id !== key);
  }

  function toggleAllRoots(checked: boolean) {
    selectedRootIds = checked ? rootGroups.map((root) => root.id) : [];
  }

  function isFirstRootRow(rows: TopDownRow[], index: number) {
    return index === 0 || String(rows[index - 1].root_id) !== String(rows[index].root_id);
  }

  function rootRowSpan(rows: TopDownRow[], index: number) {
    const rootId = String(rows[index].root_id);
    let span = 1;
    while (index + span < rows.length && String(rows[index + span].root_id) === rootId) {
      span += 1;
    }
    return span;
  }

  async function downloadTopDownExcel() {
    if (!selectedDepartmentCode) {
      errorMessage = "부서명을 선택해 주세요.";
      return;
    }
    if (!selectedBusinessCode) {
      errorMessage = "업무구분을 선택해 주세요.";
      return;
    }

    exportingTopDown = true;
    errorMessage = "";
    try {
      const params = new URLSearchParams({
        fileName: shellFile.trim(),
        refType: selectedRefType,
        deptSeCd: selectedDepartmentCode
      });
      if (selectedPair) {
        params.set("srcServer", selectedPair.srcServer);
        params.set("tgtServer", selectedPair.tgtServer);
      }
      if (selectedBusinessCode) params.set("bizSeCd", selectedBusinessCode);
      const response = await fetch(`${$rooturl}/dependencytrace/top-down/export?${params.toString()}`);
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.message || response.statusText);
      }

      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "소스분석_하향식.xlsx";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "하향식 종속성 엑셀 생성에 실패했습니다.";
    } finally {
      exportingTopDown = false;
    }
  }

  function downloadBottomUpExcel() {
    if (!bottomUpRows.length) return;

    const data = [
      ["부서명", "업무코드", "DB 테이블", "SQL 파일 (.sql)", "프로그램 (.ts)", "최상위 스케줄러 (.sh)"],
      ...bottomUpRows.map((row) => [
        row.dept_se_nm ?? "-",
        row.biz_se_nm ?? row.biz_se_cd,
        row.db_table,
        row.sql_file ?? "",
        row.program_file ?? "",
        row.scheduler_file ?? ""
      ])
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    worksheet["!cols"] = [
      { wch: 24 },
      { wch: 20 },
      { wch: 28 },
      { wch: 36 },
      { wch: 36 },
      { wch: 36 }
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "상향식 종속성");
    const targetLabel = targetName.trim().replace(/[<>:"/\\|?*]/g, "_");
    XLSX.writeFile(workbook, `상향식_종속성_${targetLabel}.xlsx`);
  }

  function downloadContentExcel() {
    const selectedIds = new Set(selectedContentLogIds);
    const rows = contentRows.filter((row) => selectedIds.has(String(row.log_id)));
    if (!rows.length) return;

    const data = [
      ["부서명", "업무코드", "파일명", "확장자", "파일 경로", "AS-IS 서버", "TO-BE 서버", "라인 수", "파일 크기(bytes)", "동기화 시각", "검색어 주변 내용"],
      ...rows.map((row) => [
        row.dept_se_nm ?? "-",
        row.biz_se_cd,
        row.file_name,
        row.file_ext,
        row.file_path,
        row.src_server,
        row.tgt_server,
        row.line_count ?? "",
        row.file_size ?? "",
        row.synced_at ?? "",
        row.content_preview ?? ""
      ])
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    worksheet["!cols"] = [
      { wch: 24 },
      { wch: 20 },
      { wch: 32 },
      { wch: 12 },
      { wch: 60 },
      { wch: 24 },
      { wch: 24 },
      { wch: 12 },
      { wch: 18 },
      { wch: 22 },
      { wch: 80 }
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "파일 내용 검색");
    const keywordLabel = contentKeyword.trim().replace(/[<>:"/\\|?*]/g, "_");
    XLSX.writeFile(workbook, `파일내용검색_${keywordLabel}_${rows.length}개파일.xlsx`);
  }

  function downloadFileSearchExcel() {
    const selectedIds = new Set(selectedFileSearchLogIds);
    const rows = fileSearchRows.filter((row) => selectedIds.has(String(row.log_id)));
    if (!rows.length) return;

    const data = [
      ["부서명", "업무코드", "파일명", "확장자", "라인 수", "파일 크기(bytes)", "동기화 시각"],
      ...rows.map((row) => [
        row.dept_se_nm ?? "-",
        row.biz_se_cd,
        row.file_name,
        row.file_ext,
        row.line_count ?? "",
        row.file_size == null ? "" : Number(row.file_size),
        row.synced_at ?? ""
      ])
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    worksheet["!cols"] = [
      { wch: 24 },
      { wch: 20 },
      { wch: 32 },
      { wch: 12 },
      { wch: 12 },
      { wch: 18 },
      { wch: 22 }
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "파일 검색");
    const fileNameLabel = fileNameSearch.trim().replace(/[<>:"/\\|?*]/g, "_") || "전체";
    XLSX.writeFile(workbook, `파일검색_${fileNameLabel}_${rows.length}개파일.xlsx`);
  }

  function toggleContentRowSelection(logId: number | string, checked: boolean) {
    const key = String(logId);
    selectedContentLogIds = checked
      ? [...new Set([...selectedContentLogIds, key])]
      : selectedContentLogIds.filter((id) => id !== key);
  }

  function toggleAllContentRows(checked: boolean) {
    selectedContentLogIds = checked
      ? contentRows.map((row) => String(row.log_id))
      : [];
  }

  async function loadTopDownPage(afterRootId: string) {
    if (!topDownPageQuery) return false;
    const params = new URLSearchParams({
      fileName: topDownPageQuery.fileName,
      refType: topDownPageQuery.refType,
      afterRootId,
      bizSeCd: topDownPageQuery.bizSeCd,
      deptSeCd: topDownPageQuery.deptSeCd
    });
    if (topDownPageQuery.srcServer && topDownPageQuery.tgtServer) {
      params.set("srcServer", topDownPageQuery.srcServer);
      params.set("tgtServer", topDownPageQuery.tgtServer);
    }

    loading = true;
    hasSearched = true;
    errorMessage = "";
    topDownRows = [];
    selectedRootIds = [];
    expandedNodeIds = new Set();
    topDownPageRootCount = 0;
    topDownHasNextPage = false;
    topDownNextCursor = null;
    try {
      const response = await fetch(
        `${$rooturl}/dependencytrace/top-down/page?${params.toString()}`
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      const page = body as TopDownPageResponse;
      topDownRows = page.rows;
      topDownPageRootCount = page.rootCount;
      topDownHasNextPage = page.hasNextPage;
      topDownNextCursor = page.nextAfterRootId;
      expandedNodeIds = new Set(
        topDownRows
          .filter((row) => row.has_child_flag === "Y")
          .map(rowPathKey)
      );
      return true;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "종속성 조회에 실패했습니다.";
      return false;
    } finally {
      loading = false;
    }
  }

  async function goToNextTopDownPage() {
    if (loading || !topDownHasNextPage || !topDownNextCursor) return;
    const nextPageIndex = topDownPageIndex + 1;
    if (await loadTopDownPage(topDownNextCursor)) {
      topDownPageStarts = [
        ...topDownPageStarts.slice(0, nextPageIndex),
        topDownNextCursor
      ];
      topDownPageIndex = nextPageIndex;
    }
  }

  async function goToPreviousTopDownPage() {
    if (loading || topDownPageIndex === 0) return;
    const previousPageIndex = topDownPageIndex - 1;
    if (await loadTopDownPage(topDownPageStarts[previousPageIndex])) {
      topDownPageIndex = previousPageIndex;
    }
  }

  async function searchFileNames() {
    const trimmedFileName = fileNameSearch.trim();
    if (!trimmedFileName && !selectedDepartmentCode && !selectedBusinessCode) {
      fileSearchRows = [];
      selectedFileSearchLogIds = [];
      hasSearched = false;
      errorMessage = "파일명, 부서명 또는 업무코드 중 하나를 입력하거나 선택해 주세요.";
      return;
    }

    const params = new URLSearchParams();
    if (trimmedFileName) params.set("fileName", trimmedFileName);
    if (selectedBusinessCode) params.set("bizSeCd", selectedBusinessCode);
    if (selectedDepartmentCode) params.set("deptSeCd", selectedDepartmentCode);

    loading = true;
    hasSearched = true;
    errorMessage = "";
    fileSearchRows = [];
    selectedFileSearchLogIds = [];
    try {
      const response = await fetch(`${$rooturl}/dependencytrace/file-search?${params.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      if (!Array.isArray(body)) throw new Error("파일 검색 응답 형식이 올바르지 않습니다.");
      fileSearchRows = body as FileSearchRow[];
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "파일명 검색에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  async function search() {
    if (direction === "file-search") {
      await searchFileNames();
      return;
    }

    if (!selectedDepartmentCode) {
      topDownRows = [];
      bottomUpRows = [];
      contentRows = [];
      selectedContentLogIds = [];
      expandedNodeIds = new Set();
      selectedRootIds = [];
      hasSearched = false;
      errorMessage = "부서명을 선택해 주세요.";
      return;
    }
    if (direction === "top-down" && !selectedBusinessCode) {
      topDownRows = [];
      hasSearched = false;
      errorMessage = "업무구분을 선택해 주세요.";
      return;
    }
    if (direction === "bottom-up" && !targetName.trim()) {
      topDownRows = [];
      bottomUpRows = [];
      expandedNodeIds = new Set();
      selectedRootIds = [];
      hasSearched = false;
      errorMessage = "추적할 테이블명 또는 SQL 파일명을 입력해 주세요.";
      return;
    }
    if (direction === "content-search" && !contentKeyword.trim()) {
      topDownRows = [];
      bottomUpRows = [];
      contentRows = [];
      selectedContentLogIds = [];
      expandedNodeIds = new Set();
      selectedRootIds = [];
      hasSearched = false;
      errorMessage = "파일 내용에서 찾을 키워드를 입력해 주세요.";
      return;
    }
    if (direction === "top-down") {
      topDownPageStarts = ["0"];
      topDownPageIndex = 0;
      topDownPageQuery = {
        fileName: shellFile.trim(),
        refType: selectedRefType,
        bizSeCd: selectedBusinessCode,
        deptSeCd: selectedDepartmentCode,
        ...(selectedPair
          ? { srcServer: selectedPair.srcServer, tgtServer: selectedPair.tgtServer }
          : {})
      };
      await loadTopDownPage("0");
      return;
    }

    let params: URLSearchParams;
    if (!selectedPair) {
      topDownRows = [];
      bottomUpRows = [];
      contentRows = [];
      selectedContentLogIds = [];
      expandedNodeIds = new Set();
      selectedRootIds = [];
      hasSearched = false;
      errorMessage = "AS-IS/TO-BE 서버 조합을 선택해 주세요.";
      return;
    }
    params = direction === "bottom-up"
      ? new URLSearchParams({
        targetName: targetName.trim(),
        srcServer: selectedPair.srcServer,
        tgtServer: selectedPair.tgtServer
      })
      : new URLSearchParams({
        fileName: contentFileName.trim(),
        keyword: contentKeyword.trim(),
        srcServer: selectedPair.srcServer,
        tgtServer: selectedPair.tgtServer
      });

    loading = true;
    hasSearched = true;
    errorMessage = "";
    topDownRows = [];
    bottomUpRows = [];
    contentRows = [];
    selectedContentLogIds = [];
    expandedNodeIds = new Set();
    selectedRootIds = [];
    try {
      if (selectedBusinessCode) {
        params.set("bizSeCd", selectedBusinessCode);
      }
      if (selectedDepartmentCode) {
        params.set("deptSeCd", selectedDepartmentCode);
      }
      const endpoint = direction === "content-search" ? "content-search" : "bottom-up";
      const response = await fetch(`${$rooturl}/dependencytrace/${endpoint}?${params.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      if (direction === "bottom-up") {
        bottomUpRows = body as BottomUpRow[];
      } else {
        contentRows = body as ContentMatchRow[];
        selectedContentLogIds = [];
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "종속성 조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  onMount(async () => {
    await Promise.all([loadServerPairs(), loadBusinessCodes(), loadReferenceTypes()]);
    if (initialSearch) {
      direction = "top-down";
      selectedDepartmentCode = initialSearch.deptSeCd;
      await tick();
      selectedBusinessCode = initialSearch.bizSeCd;
      shellFile = initialSearch.jobId;
      selectedServerPair = "";
      await search();
      dispatch("initialSearchConsumed");
    }
  });
</script>

<div class="trace-page mx-auto w-10/12 p-3 text-white">
  <section class="rounded-lg bg-gray-700 p-4">
    <h1 class="mb-4 rounded bg-lime-600 px-3 py-2 text-lg font-semibold">소스 분석</h1>

    <div class="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="소스분석 기능">
      <button
        type="button"
        role="tab"
        aria-selected={direction === "top-down"}
        class="rounded px-4 py-2 {direction === 'top-down' ? 'bg-sky-600 text-white' : 'bg-gray-600 text-gray-200 hover:bg-gray-500'}"
        on:click={() => changeDirection("top-down")}
      >하향식 조회 (.sh → 프로그램(.ts/.cp/.sqc) → DB)</button>
      <button
        type="button"
        role="tab"
        aria-selected={direction === "bottom-up"}
        class="rounded px-4 py-2 {direction === 'bottom-up' ? 'bg-sky-600 text-white' : 'bg-gray-600 text-gray-200 hover:bg-gray-500'}"
        on:click={() => changeDirection("bottom-up")}
      >상향식 조회 (DB/SQL → 프로그램(.ts/.cp/.sqc) → .sh)</button>
      <!-- <button
        type="button"
        role="tab"
        aria-selected={direction === "content-search"}
        class="rounded px-4 py-2 {direction === 'content-search' ? 'bg-sky-600 text-white' : 'bg-gray-600 text-gray-200 hover:bg-gray-500'}"
        on:click={() => changeDirection("content-search")}
      >소스 상세분석</button> -->
      <button
        type="button"
        role="tab"
        aria-selected={direction === "file-search"}
        class="rounded px-4 py-2 {direction === 'file-search' ? 'bg-sky-600 text-white' : 'bg-gray-600 text-gray-200 hover:bg-gray-500'}"
        on:click={() => changeDirection("file-search")}
      >파일 검색</button>
    </div>

    <form
      class="mb-4 flex flex-wrap items-end gap-3 rounded bg-gray-800 p-3"
      on:submit|preventDefault={search}
    >
      <div class="w-full min-w-0 {direction === 'bottom-up' ? 'flex-[1.5_1_24rem]' : 'flex-[2_1_30rem]'}">
        <CommonCodeCascade
          parentCategory="divCd"
          childCategory="bizDiv"
          parentLabel="부서명"
          childLabel="업무코드"
          parentPlaceholder="부서 선택"
          childPlaceholder="전체 업무코드"
          bind:parentValue={selectedDepartmentCode}
          bind:childValue={selectedBusinessCode}
        />
      </div>
      {#if direction === "top-down"}
        <label class="flex min-w-56 flex-[1.4_1_18rem] flex-col gap-1 text-sm">
          <span class="whitespace-nowrap">배치 쉘 파일명 (부분 검색, 전체 조회는 비워두기)</span>
          <input class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white" bind:value={shellFile} placeholder="예: batch_main 또는 비워두기" />
        </label>
        <label class="flex min-w-48 flex-1 flex-col gap-1 text-sm">
          <span>참조 타입</span>
          <select class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white" bind:value={selectedRefType}>
            <option value="">전체 참조 타입</option>
            {#each referenceTypes as referenceType (referenceType.refType)}
              <option value={referenceType.refType}>{referenceType.refType}</option>
            {/each}
          </select>
        </label>
      {:else if direction === "bottom-up"}
        <label class="flex min-w-[20rem] flex-1 flex-col gap-1 text-sm">
          <span class="whitespace-nowrap">테이블명 또는 SQL 파일명 (LIKE 부분 검색)</span>
          <input class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white" bind:value={targetName} placeholder="예: TTSAL 또는 query_sales 일부" />
        </label>
      {:else if direction === "content-search"}
        <label class="flex min-w-56 flex-1 flex-col gap-1 text-sm">
          <span>파일명 (선택, 부분 검색)</span>
          <input class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white" bind:value={contentFileName}  />
        </label>
        <label class="flex min-w-56 flex-1 flex-col gap-1 text-sm">
          <span>파일 내용 키워드</span>
          <input class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white" bind:value={contentKeyword} placeholder="찾을 문자열 입력" />
        </label>
      {:else if direction === "file-search"}
        <label class="flex min-w-56 flex-1 flex-col gap-1 text-sm">
          <span>파일명 (선택, 부분 검색)</span>
          <input class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white" bind:value={fileNameSearch}  />
        </label>
      {/if}
      {#if direction !== "file-search"}
        <label class="flex min-w-64 flex-1 flex-col gap-1 text-sm">
          <span>AS-IS → TO-BE 서버 조합</span>
          <select
            class="rounded border border-gray-500 bg-gray-700 px-3 py-2 text-white disabled:cursor-wait disabled:opacity-60"
            bind:value={selectedServerPair}
            disabled={loadingServerPairs || !serverPairs.length}
            required={direction !== "top-down"}
          >
            {#if loadingServerPairs}
              <option value="">서버 조합 조회 중...</option>
            {:else if !serverPairs.length}
              <option value="">서버 조합 없음</option>
            {:else}
              {#if direction === "top-down"}
                <option value="">전체 서버 조합</option>
              {/if}
              {#each serverPairs as pair}
                <option value={`${pair.srcServer}\u0000${pair.tgtServer}`}>
                  {pair.srcServer} → {pair.tgtServer}
                </option>
              {/each}
            {/if}
          </select>
        </label>
      {/if}
      <button
        type="submit"
        class="rounded bg-lime-600 px-5 py-2 font-semibold text-white hover:bg-lime-500 disabled:cursor-wait disabled:opacity-60"
        disabled={loading || (direction !== "file-search" && (loadingServerPairs || !serverPairs.length))}
      >{loading ? "조회 중..." : "조회"}</button>
    </form>

    {#if errorMessage}
      <p class="mb-3 text-red-200" role="alert">{errorMessage}</p>
    {/if}

    <div class="overflow-auto rounded bg-gray-800">
      {#if direction === "top-down"}
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-600 px-3 py-2">
          <p class="text-sm text-yellow-100">
            이번 페이지 배치 쉘 {topDownPageRootCount}개
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="rounded bg-sky-700 px-4 py-2 text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
              on:click={() => (showTransferStatus = true)}
              disabled={selectedRootIds.length === 0 || !selectedPair}
            >이관상태 조회</button>
            <button
              type="button"
              class="rounded bg-gray-500 px-4 py-2 text-yellow-100 hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
              on:click={downloadTopDownExcel}
              disabled={!selectedPair || loading || exportingTopDown}
            >{exportingTopDown ? "엑셀 생성 중..." : "조회조건 전체 엑셀 다운로드"}</button>
          </div>
        </div>

        <SourceTransferStatusModal
          bind:open={showTransferStatus}
          rootIds={selectedRootIds}
          srcServer={selectedPair?.srcServer ?? ""}
          tgtServer={selectedPair?.tgtServer ?? ""}
        />
        <SourceFileContentModal
          bind:open={showFileContent}
          logId={selectedFileLogId}
          fileName={selectedFileName}
          fileExt={selectedFileExt}
        />
        <table class="w-full min-w-[600px] border-collapse text-sm">
          <thead class="bg-zinc-600">
            <tr>
              <th class="border border-gray-600 p-2">부서명</th>
              <th class="border border-gray-600 p-2">업무코드</th>
              <th class="border border-gray-600 p-2">
                <label class="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    class="accent-sky-400"
                    aria-label="배치 쉘 전체 선택"
                    checked={allRootsSelected}
                    indeterminate={someRootsSelected}
                    disabled={!rootGroups.length || loading}
                    on:change={(event) => toggleAllRoots(event.currentTarget.checked)}
                  />
                  <span>배치 쉘</span>
                </label>
              </th>
              <th class="border border-gray-600 p-2">소스분석결과</th>
              <th class="border border-gray-600 p-2">단계</th>
              <th class="border border-gray-600 p-2">호출자 파일</th>
              <th class="border border-gray-600 p-2">참조 타입</th>
            </tr>
          </thead>
          <tbody>
            {#if loading}
              <tr><td class="p-6 text-center text-gray-300" colspan="7">소스 분석결과를 조회하고 있습니다...</td></tr>
            {:else if visibleTopDownRows.length}
              {#each visibleTopDownRows as row, index (rowPathKey(row))}
                <tr class="hover:bg-gray-700">
                  {#if isFirstRootRow(visibleTopDownRows, index)}
                    <td
                      class="border border-gray-600 p-2 align-middle"
                      rowspan={rootRowSpan(visibleTopDownRows, index)}
                    >{row.root_dept_nm ?? "-"}</td>
                  {/if}
                  {#if isFirstRootRow(visibleTopDownRows, index)}
                    <td
                      class="border border-gray-600 p-2 align-middle"
                      rowspan={rootRowSpan(visibleTopDownRows, index)}
                    >{row.root_biz_se_nm ?? row.root_biz_se_cd}</td>
                  {/if}
                  {#if isFirstRootRow(visibleTopDownRows, index)}
                    <td
                      class="border border-gray-600 p-2 align-middle"
                      rowspan={rootRowSpan(visibleTopDownRows, index)}
                    >
                      <label class="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          class="accent-sky-400"
                          aria-label="{row.root_file_name} 종속성 엑셀 다운로드 선택"
                          checked={selectedRootIds.includes(String(row.root_id))}
                          on:change={(event) => toggleRootSelection(row.root_id, event.currentTarget.checked)}
                        />
                        <span>{row.root_file_name}</span>
                      </label>
                    </td>
                  {/if}
                  <td class="border border-gray-600 p-2">
                    <div class="flex items-center gap-2" style={`padding-left: ${(row.depth - 1) * 1.5}rem`}>
                      {#if row.has_child_flag === "Y" && !selectedRefType}
                        <button
                          type="button"
                          class="w-5 rounded text-center text-yellow-200 hover:bg-gray-600"
                          aria-label="{expandedNodeIds.has(rowPathKey(row)) ? '접기' : '펼치기'} {row.current_target}"
                          aria-expanded={expandedNodeIds.has(rowPathKey(row))}
                          on:click={() => toggleNode(rowPathKey(row))}
                        >{expandedNodeIds.has(rowPathKey(row)) ? "▾" : "▸"}</button>
                      {:else}
                        <span class="w-5 text-center text-gray-500">·</span>
                      {/if}
                      <span>{row.current_target}</span>
                    </div>
                  </td>
                  <td class="border border-gray-600 p-2 text-center">{row.depth}</td>
                  <td class="border border-gray-600 p-2">
                    <button
                      type="button"
                      class="text-left text-sky-300 underline decoration-dotted underline-offset-2 hover:text-sky-100"
                      on:click={() => showCallerFileContent(row)}
                    >{row.parent_file_name} <span class="text-gray-400">({row.parent_file_ext})</span></button>
                  </td>
                  <td class="border border-gray-600 p-2 text-center">{row.current_target_type}</td>
                </tr>
              {/each}
            {:else}
              <tr><td class="p-6 text-center text-gray-300" colspan="7">{hasSearched ? "조회 결과가 없습니다." : "조건을 입력하고 조회해 주세요."}</td></tr>
            {/if}
          </tbody>
        </table>
        {#if hasSearched}
          <div class="flex flex-wrap items-center justify-center gap-3 border-t border-gray-600 px-3 py-3">
            <button
              type="button"
              class="rounded bg-gray-600 px-4 py-2 text-white hover:bg-gray-500 disabled:cursor-not-allowed disabled:opacity-50"
              on:click={goToPreviousTopDownPage}
              disabled={loading || topDownPageIndex === 0}
            >이전</button>
            <span class="text-sm text-gray-200">
              {topDownPageIndex + 1}페이지 · 쉘 앵커 {topDownPageRootCount}개
            </span>
            <button
              type="button"
              class="rounded bg-gray-600 px-4 py-2 text-white hover:bg-gray-500 disabled:cursor-not-allowed disabled:opacity-50"
              on:click={goToNextTopDownPage}
              disabled={loading || !topDownHasNextPage}
            >다음</button>
          </div>
        {/if}
      {:else if direction === "bottom-up"}
        <div class="flex justify-end border-b border-gray-600 px-3 py-2">
          <button
            type="button"
            class="rounded bg-gray-500 px-4 py-2 text-yellow-100 hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
            on:click={downloadBottomUpExcel}
            disabled={!bottomUpRows.length || loading}
          >엑셀 다운로드{bottomUpRows.length ? ` (${bottomUpRows.length}건)` : ""}</button>
        </div>
        <SourceFileContentModal
          bind:open={showFileContentBottomUpRow}
          logId={selectedFileLogId}
          fileName={selectedFileName}
          fileExt={selectedFileExt}
        />
        <table class="w-full min-w-[700px] border-collapse text-sm">
          <thead class="bg-zinc-600">
            <tr>
              <th class="border border-gray-600 p-2">부서명</th>
              <th class="border border-gray-600 p-2">업무코드</th>
              <th class="border border-gray-600 p-2">대상 테이블</th>
              <!--<th class="border border-gray-600 p-2">SQL 파일 (.sql)</th>-->
              <th class="border border-gray-600 p-2">프로그램 (.ts/.cp/.sqc)</th>
              <th class="border border-gray-600 p-2">최상위 스케줄러 (.sh)</th>
            </tr>
          </thead>
          <tbody>
            {#if loading}
              <tr><td class="p-6 text-center text-gray-300" colspan="6">종속성을 조회하고 있습니다...</td></tr>
            {:else if bottomUpRows.length}
              {#each bottomUpRows as row}
                <tr class="hover:bg-gray-700">
                  <td class="border border-gray-600 p-2">{row.dept_se_nm ?? "-"}</td>
                  <td class="border border-gray-600 p-2">{row.biz_se_cd}</td>
                  <td class="border border-gray-600 p-2">{row.db_table}</td>
                 <!-- <td class="border border-gray-600 p-2">{row.sql_file ?? "-"}</td> --> 
                 <!-- <td class="border border-gray-600 p-2">{row.program_file ?? "-"} -->
                  <td class="border border-gray-600 p-2">
                      {#if row.program_file && row.program_log_id}
                        <button
                          type="button"
                          class="text-left text-sky-300 underline decoration-dotted underline-offset-2 hover:text-sky-100"
                          on:click={() => showCallerFileContentBottomUpRow(row)}
                        >
                          {row.program_file}
                        </button>
                      {:else}
                        {row.program_file ?? "-"}
                      {/if}

                  </td>
                  <td class="border border-gray-600 p-2">{row.scheduler_file ?? "-"}</td>
                </tr>
              {/each}
            {:else}
              <tr><td class="p-6 text-center text-gray-300" colspan="6">{hasSearched ? "조회 결과가 없습니다." : "조건을 입력하고 조회해 주세요."}</td></tr>
            {/if}
          </tbody>
        </table>
      {:else if direction === "content-search"}
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-600 px-3 py-2">
          <p class="text-sm text-yellow-100">
            소스 상세분석 검색 결과 {contentRows.length}건
            {selectedContentLogIds.length ? ` · ${selectedContentLogIds.length}개 선택` : ""}
          </p>
          <button
            type="button"
            class="rounded bg-gray-500 px-4 py-2 text-yellow-100 hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
            on:click={downloadContentExcel}
            disabled={!selectedContentLogIds.length || loading}
          >엑셀 다운로드{selectedContentLogIds.length ? ` (${selectedContentLogIds.length}개 파일)` : ""}</button>
        </div>
        <table class="w-full min-w-[1300px] border-collapse text-sm">
          <thead class="bg-zinc-600">
            <tr>
              <th class="border border-gray-600 p-2">
                <input
                  type="checkbox"
                  class="accent-sky-400"
                  aria-label="검색된 파일 전체 선택"
                  checked={allContentRowsSelected}
                  indeterminate={someContentRowsSelected}
                  disabled={!contentRows.length || loading}
                  on:change={(event) => toggleAllContentRows(event.currentTarget.checked)}
                />
              </th>
              <th class="border border-gray-600 p-2">부서명</th>
              <th class="border border-gray-600 p-2">업무코드</th>
              <th class="border border-gray-600 p-2">파일명</th>
              <th class="border border-gray-600 p-2">확장자</th>
              <th class="border border-gray-600 p-2">파일 경로</th>
              <th class="border border-gray-600 p-2">라인 수</th>
              <th class="border border-gray-600 p-2">파일 크기</th>
              <th class="border border-gray-600 p-2">동기화 시각</th>
              <th class="border border-gray-600 p-2">검색어 주변 내용</th>
            </tr>
          </thead>
          <tbody>
            {#if loading}
              <tr><td class="p-6 text-center text-gray-300" colspan="10">파일 내용을 검색하고 있습니다...</td></tr>
            {:else if contentRows.length}
              {#each contentRows as row (`${row.log_id}`)}
                <tr class="hover:bg-gray-700">
                  <td class="border border-gray-600 p-2 text-center">
                    <input
                      type="checkbox"
                      class="accent-sky-400"
                      aria-label="{row.file_name} 엑셀 다운로드 선택"
                      checked={selectedContentLogIds.includes(String(row.log_id))}
                      on:change={(event) => toggleContentRowSelection(row.log_id, event.currentTarget.checked)}
                    />
                  </td>
                  <td class="border border-gray-600 p-2">{row.dept_se_nm ?? "-"}</td>
                  <td class="border border-gray-600 p-2">{row.biz_se_cd}</td>
                  <td class="border border-gray-600 p-2">{row.file_name}</td>
                  <td class="border border-gray-600 p-2 text-center">{row.file_ext}</td>
                  <td class="border border-gray-600 p-2">{row.file_path}</td>
                  <td class="border border-gray-600 p-2 text-right">{row.line_count ?? "-"}</td>
                  <td class="border border-gray-600 p-2 text-right">{row.file_size == null ? "-" : Number(row.file_size).toLocaleString()}</td>
                  <td class="border border-gray-600 p-2">{row.synced_at ?? "-"}</td>
                  <td class="max-w-[36rem] whitespace-pre-wrap break-all border border-gray-600 p-2">{row.content_preview ?? ""}</td>
                </tr>
              {/each}
            {:else}
              <tr><td class="p-6 text-center text-gray-300" colspan="10">{hasSearched ? "검색 결과가 없습니다." : "키워드를 입력하고 조회해 주세요."}</td></tr>
            {/if}
          </tbody>
        </table>
      {:else}
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-600 px-3 py-2">
          <p class="text-sm text-yellow-100">
            파일 검색 결과 {fileSearchRows.length}건
            {selectedFileSearchLogIds.length ? ` · ${selectedFileSearchLogIds.length}개 선택` : ""}
          </p>
          <button
            type="button"
            class="rounded bg-gray-500 px-4 py-2 text-yellow-100 hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
            on:click={downloadFileSearchExcel}
            disabled={!selectedFileSearchLogIds.length || loading}
          >엑셀 다운로드{selectedFileSearchLogIds.length ? ` (${selectedFileSearchLogIds.length}개 파일)` : ""}</button>
        </div>
        <SourceFileContentModal
          bind:open={showFileContentBottomUpRow}
          logId={selectedFileLogId}
          fileName={selectedFileName}
          fileExt={selectedFileExt}
        />
        <table class="w-full min-w-[950px] border-collapse text-sm">
          <thead class="bg-zinc-600">
            <tr>
              <th class="border border-gray-600 p-2">
                <input
                  type="checkbox"
                  class="accent-sky-400"
                  aria-label="검색된 파일 전체 선택"
                  checked={allFileSearchRowsSelected}
                  indeterminate={someFileSearchRowsSelected}
                  disabled={!fileSearchRows.length || loading}
                  on:change={(event) => toggleAllFileSearchRows(event.currentTarget.checked)}
                />
              </th>
              <th class="border border-gray-600 p-2">부서명</th>
              <th class="border border-gray-600 p-2">업무코드</th>
              <th class="border border-gray-600 p-2">파일명</th>
              <th class="border border-gray-600 p-2">확장자</th>
              <th class="border border-gray-600 p-2">라인 수</th>
              <th class="border border-gray-600 p-2">파일 크기</th>
              <th class="border border-gray-600 p-2">동기화 시각</th>
            </tr>
          </thead>
          <tbody>
            {#if loading}
              <tr><td class="p-6 text-center text-gray-300" colspan="8">파일 목록을 조회하고 있습니다...</td></tr>
            {:else if fileSearchRows.length}
              {#each fileSearchRows as row (`${row.log_id}`)}
                <tr class="hover:bg-gray-700">
                  <td class="border border-gray-600 p-2 text-center">
                    <input
                      type="checkbox"
                      class="accent-sky-400"
                      aria-label="{row.file_name} 선택"
                      checked={selectedFileSearchLogIds.includes(String(row.log_id))}
                      on:change={(event) => toggleFileSearchRowSelection(row.log_id, event.currentTarget.checked)}
                    />
                  </td>
                  <td class="border border-gray-600 p-2">{row.dept_se_nm ?? "-"}</td>
                  <td class="border border-gray-600 p-2">{row.biz_se_nm ?? row.biz_se_cd}</td>
                  <td class="border border-gray-600 p-2">
                    <button
                      type="button"
                      class="text-left text-sky-300 underline decoration-dotted underline-offset-2 hover:text-sky-100"
                      on:click={() => showFileSearchContent(row)}
                    >{row.file_name}</button>
                  </td>
                  <td class="border border-gray-600 p-2 text-center">{row.file_ext}</td>
                  <td class="border border-gray-600 p-2 text-right">{row.line_count ?? "-"}</td>
                  <td class="border border-gray-600 p-2 text-right">{row.file_size == null ? "-" : Number(row.file_size).toLocaleString()}</td>
                  <td class="border border-gray-600 p-2">{row.synced_at ?? "-"}</td>
                </tr>
              {/each}
            {:else}
              <tr><td class="p-6 text-center text-gray-300" colspan="8">{hasSearched ? "검색 결과가 없습니다." : "파일명, 부서명 또는 업무코드를 입력하거나 선택해 주세요."}</td></tr>
            {/if}
          </tbody>
        </table>
      {/if}
    </div>
  </section>
</div>
