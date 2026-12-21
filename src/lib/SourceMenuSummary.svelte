<script lang="ts">
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";

  type SummaryRow = {
    biz_se_cd: string;
    biz_se_nm: string | null;
    dept_se_nm: string | null;
    sh_count: number | string;
    ts_count: number | string;
    cp_count: number | string;
    sqc_count: number | string;
    jas_count: number | string;
    file_count: number | string;
  };

  let rows: SummaryRow[] = [];
  let loading = false;
  let errorMessage = "";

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
      if (!Array.isArray(body)) throw new Error("파일 요약 응답 형식이 올바르지 않습니다.");
      rows = body as SummaryRow[];
    } catch (error) {
      errorMessage = error instanceof Error
        ? error.message
        : "업무코드별 파일 요약 조회에 실패했습니다.";
    } finally {
      loading = false;
    }
  }
</script>

<div class="mx-auto w-10/12 p-3 text-white">
  <section class="rounded-lg bg-gray-700 p-4">
    <h1 class="mb-4 rounded bg-lime-600 px-3 py-2 text-lg font-semibold">소스분석 · 메뉴 요약</h1>
    <p class="mb-4 text-sm text-gray-200">
      페이지 진입 시 업무코드별 파일·배치 건수를 자동 집계합니다. File은 IN/OUT 참조 파일의 중복을 제외한 수입니다.
    </p>

    {#if errorMessage}
      <p class="mb-4 rounded border border-red-500 bg-red-950/40 p-3 text-red-200" role="alert">
        {errorMessage}
      </p>
    {:else if loading}
      <p class="rounded bg-gray-800 p-8 text-center text-gray-300">파일 수를 집계하고 있습니다...</p>
    {:else if rows.length}
      <div class="overflow-x-auto rounded-lg border border-gray-600">
        <table class="w-full border-collapse text-left text-sm">
          <thead class="bg-gray-800 text-gray-100">
            <tr>
              <th class="whitespace-nowrap p-3">업무코드</th>
              <th class="whitespace-nowrap p-3 text-right">.sh</th>
              <th class="whitespace-nowrap p-3 text-right">.ts</th>
              <th class="whitespace-nowrap p-3 text-right">.cp</th>
              <th class="whitespace-nowrap p-3 text-right">.sqc</th>
              <th class="whitespace-nowrap p-3 text-right">JAS</th>
              <th class="whitespace-nowrap p-3 text-right">File</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.biz_se_cd)}
              <tr class="border-t border-gray-600 hover:bg-gray-600/50">
                <th scope="row" class="p-3 font-medium">
                  <span>{row.biz_se_cd}</span>
                  <span class="ml-2 text-gray-200">{row.biz_se_nm ?? "-"}</span>
                  <span class="mt-1 block text-xs font-normal text-gray-400">{row.dept_se_nm ?? "-"}</span>
                </th>
                <td class="p-3 text-right">{Number(row.sh_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.ts_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.cp_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.sqc_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.jas_count).toLocaleString()}</td>
                <td class="p-3 text-right">{Number(row.file_count).toLocaleString()}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="rounded bg-gray-800 p-8 text-center text-gray-300">조회할 업무코드가 없습니다.</p>
    {/if}
  </section>
</div>
