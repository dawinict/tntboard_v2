<script lang="ts">
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import * as XLSX from "xlsx-js-style";

  type SummaryRow = {
    biz_se_cd: string;
    biz_se_nm: string | null;
    dept_se_nm: string | null;
    sh_count: number | string;
    ts_count: number | string;
    cp_count: number | string;
    sqc_count: number | string;
    jas_count: number | string;
    in_file_count: number | string;
    out_file_count: number | string;
  };

  let rows: SummaryRow[] = [];
  let loading = false;
  let errorMessage = "";
  let countedAt = ""; // 서버가 건수를 센 시각
  let isOld = false; // 소스가 바뀌어 서버가 새로 세는 중이면 true
  $: totals = rows.reduce(
    (sum, row) => ({
      sh_count: sum.sh_count + Number(row.sh_count),
      ts_count: sum.ts_count + Number(row.ts_count),
      cp_count: sum.cp_count + Number(row.cp_count),
      sqc_count: sum.sqc_count + Number(row.sqc_count),
      jas_count: sum.jas_count + Number(row.jas_count),
      in_file_count: sum.in_file_count + Number(row.in_file_count),
      out_file_count: sum.out_file_count + Number(row.out_file_count),
    }),
    { sh_count: 0, ts_count: 0, cp_count: 0, sqc_count: 0, jas_count: 0, in_file_count: 0, out_file_count: 0 },
  );
  /** 서버가 아직 InFile/OutFile 건수를 보내지 않으면 NaN 대신 "-" 로 보여 줌 */
  function fileCountText(count: number | string) {
    const value = Number(count);
    return Number.isNaN(value) ? "-" : value.toLocaleString();
  }

  onMount(() => {
    void loadSummary();
  });

  async function loadSummary() {
    loading = true;
    errorMessage = "";
    rows = [];

    try {
      const response = await fetch(`${$rooturl}/dependencytrace/summary`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      if (!Array.isArray(body.rows)) throw new Error("파일 요약 응답 형식이 올바르지 않습니다.");
      rows = body.rows as SummaryRow[];
      countedAt = body.countedAt ? new Date(body.countedAt).toLocaleString() : "";
      isOld = body.isOld;
    } catch (error) {
      errorMessage = error instanceof Error
        ? error.message
        : "업무코드별 파일 요약 조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }

  function downloadExcel() {
    const data = [
      ["부서명", "업무코드", "업무명", ".sh", ".ts", ".cp", ".sqc", "JAS", "InFile", "OutFile"],
      ...rows.map((row) => [
        row.dept_se_nm ?? "",
        row.biz_se_cd,
        row.biz_se_nm ?? "",
        Number(row.sh_count),
        Number(row.ts_count),
        Number(row.cp_count),
        Number(row.sqc_count),
        Number(row.jas_count),
        Number(row.in_file_count),
        Number(row.out_file_count),
      ]),
      ["합계", "", "", totals.sh_count, totals.ts_count, totals.cp_count,
        totals.sqc_count, totals.jas_count, totals.in_file_count, totals.out_file_count],
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "소스 통계");
    XLSX.writeFile(workbook, "소스 통계.xlsx");
  }
</script>

<div class="fit-page mx-auto w-10/12 p-3 text-white">
  <section class="fit-card rounded-lg bg-gray-700 p-4">
    <div class="mb-4 flex items-center justify-between gap-3">
      <h1 class="rounded bg-lime-600 px-3 py-2 text-lg font-semibold">소스 통계</h1>
      <button
        type="button"
        class="rounded bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={loading || rows.length === 0}
        on:click={downloadExcel}
      >엑셀 다운로드</button>
    </div>

    {#if errorMessage}
      <p class="mb-4 rounded border border-red-500 bg-red-950/40 p-3 text-red-200" role="alert">
        {errorMessage}
      </p>
    {:else if loading}
      <p class="rounded bg-gray-800 p-8 text-center text-gray-300">파일 수를 집계하고 있습니다...</p>
    {:else if rows.length}
      {#if isOld}
        <p class="mb-3 text-sm text-yellow-200" role="status">
          소스가 바뀌어 건수를 새로 세고 있습니다. 지금 숫자는 {countedAt} 기준입니다. 잠시 뒤 화면을 다시 열어 주세요.
        </p>
      {/if}
      <div class="fit-body overflow-x-auto rounded-lg border border-gray-600">
        <table class="w-full min-w-[56rem] table-fixed border-collapse text-left text-sm">
          <!-- 숫자 칸 7개는 폭을 똑같이 맞춤 -->
          <colgroup>
            <col class="w-[14%]" />
            <col class="w-[30%]" />
            <col span="7" class="w-[8%]" />
          </colgroup>
          <thead class="bg-gray-800 text-gray-100">
            <tr>
              <th class="whitespace-nowrap p-3">부서명</th>
              <th class="whitespace-nowrap p-3">업무코드</th>
              <th class="whitespace-nowrap p-3 text-right">.sh</th>
              <th class="whitespace-nowrap p-3 text-right">.ts</th>
              <th class="whitespace-nowrap p-3 text-right">.cp</th>
              <th class="whitespace-nowrap p-3 text-right">.sqc</th>
              <th class="whitespace-nowrap p-3 text-right">JAS</th>
              <th class="whitespace-nowrap p-3 text-right">InFile</th>
              <th class="whitespace-nowrap p-3 text-right">OutFile</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.biz_se_cd)}
              <tr class="border-t border-gray-600 hover:bg-gray-600/50">
                <td class="p-3">{row.dept_se_nm ?? "-"}</td>
                <th scope="row" class="p-3 font-medium">
                  <span>{row.biz_se_cd}</span>
                  <span class="ml-2 text-gray-200">{row.biz_se_nm ?? "-"}</span>
                </th>
                <td class="p-3 text-right">{Number(row.sh_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.ts_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.cp_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.sqc_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.jas_count).toLocaleString()}</td>
                <td class="p-3 text-right">{fileCountText(row.in_file_count)}</td>
                <td class="p-3 text-right">{fileCountText(row.out_file_count)}</td>
              </tr>
            {/each}
            <tr class="border-t-2 border-gray-500 bg-gray-800 font-semibold">
              <th scope="row" colspan="2" class="p-3">합계</th>
              <td class="p-3 text-right">{totals.sh_count.toLocaleString()}</td>
              <td class="p-3 text-right">{totals.ts_count.toLocaleString()}</td>
              <td class="p-3 text-right">{totals.cp_count.toLocaleString()}</td>
              <td class="p-3 text-right">{totals.sqc_count.toLocaleString()}</td>
              <td class="p-3 text-right">{totals.jas_count.toLocaleString()}</td>
              <td class="p-3 text-right">{fileCountText(totals.in_file_count)}</td>
              <td class="p-3 text-right">{fileCountText(totals.out_file_count)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    {:else}
      <p class="rounded bg-gray-800 p-8 text-center text-gray-300">조회할 업무코드가 없습니다.</p>
    {/if}
  </section>
</div>
