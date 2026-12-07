<script lang="ts">
  import { rooturl } from "../../aqtstore";

  export let open = false;
  export let rootIds: Array<number | string> = [];
  export let srcServer = "";
  export let tgtServer = "";
  export let title = "소스 파일 이관 상태";

  type TransferStatusRow = {
    root_id: number | string;
    depth: number;
    root_file_name: string;
    file_path: string;
    file_name: string;
    file_ext: string;
    latest_trns_se_nm: string | null;
    latest_trns_dt: string | null;
    latest_trns_deg: number | null;
  };

  let rows: TransferStatusRow[] = [];
  let loading = false;
  let errorMessage = "";
  let loadedRequest = "";

  $: requestKey = `${rootIds.join(",")}|${srcServer}|${tgtServer}`;
  $: if (open && rootIds.length && srcServer && tgtServer && requestKey !== loadedRequest) {
    loadStatus(requestKey);
  }

  async function loadStatus(key: string) {
    loadedRequest = key;
    loading = true;
    errorMessage = "";
    rows = [];
    try {
      const response = await fetch(`${$rooturl}/dependencytrace/top-down/transfer-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootIds, srcServer, tgtServer })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      if (key === requestKey) rows = body as TransferStatusRow[];
    } catch (error) {
      if (key === requestKey) {
        errorMessage = error instanceof Error ? error.message : "이관 상태 조회에 실패했습니다.";
      }
    } finally {
      if (key === requestKey) loading = false;
    }
  }

  function close() {
    open = false;
  }

  function formatDate(value: string | null) {
    return value && /^\d{8}$/.test(value)
      ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
      : value || "-";
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/70 p-4"
    role="presentation"
    on:click={(event) => {
      if (event.target === event.currentTarget) close();
    }}
  >
    <section
      class="w-full max-w-6xl overflow-hidden rounded-lg bg-white text-gray-900 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-transfer-status-title"
    >
      <header class="flex items-center justify-between gap-4 border-b border-gray-300 p-4">
        <div>
          <h2 id="source-transfer-status-title" class="text-xl font-semibold">{title}</h2>
          <p class="mt-1 text-sm text-gray-600">선택한 쉘과 하위 실제 파일 · 파일이관(t01) 최신 이력</p>
        </div>
        <button
          type="button"
          class="rounded border border-gray-400 px-4 py-2 hover:bg-gray-100"
          on:click={close}
        >닫기</button>
      </header>
      <div class="max-h-[70vh] overflow-auto">
        {#if loading}
          <p class="p-8 text-center text-gray-600">이관 상태를 조회하고 있습니다...</p>
        {:else if errorMessage}
          <p class="p-8 text-center text-red-700" role="alert">{errorMessage}</p>
        {:else if !rows.length}
          <p class="p-8 text-center text-gray-600">조회할 소스 파일이 없습니다.</p>
        {:else}
          <table class="w-full border-collapse text-left text-sm">
            <thead class="sticky top-0 bg-gray-200">
              <tr>
                <th class="border-b border-gray-300 p-3">최상위 쉘</th>
                <th class="border-b border-gray-300 p-3">단계</th>
                <th class="border-b border-gray-300 p-3">파일경로</th>
                <th class="border-b border-gray-300 p-3">파일명</th>
                <th class="border-b border-gray-300 p-3">확장자</th>
                <th class="border-b border-gray-300 p-3">최종 이관일</th>
                <th class="border-b border-gray-300 p-3">이관구분</th>
                <th class="border-b border-gray-300 p-3">최종 회차</th>
              </tr>
            </thead>
            <tbody>
              {#each rows as row (`${row.root_id}:${row.file_path}:${row.file_name}:${row.file_ext}`)}
                <tr class="hover:bg-sky-50">
                  <td class="border-b border-gray-200 p-3">{row.root_file_name}</td>
                  <td class="border-b border-gray-200 p-3">{row.depth === 0 ? "최상위" : row.depth}</td>
                  <td class="break-all border-b border-gray-200 p-3">{row.file_path}</td>
                  <td class="border-b border-gray-200 p-3">{row.file_name}</td>
                  <td class="border-b border-gray-200 p-3">{row.file_ext}</td>
                  <td class="whitespace-nowrap border-b border-gray-200 p-3">{formatDate(row.latest_trns_dt)}</td>
                  <td class="border-b border-gray-200 p-3">{row.latest_trns_se_nm ?? "-"}</td>
                  <td class="border-b border-gray-200 p-3">{row.latest_trns_deg ?? "-"}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
      <footer class="border-t border-gray-300 p-3 text-right text-sm text-gray-600">
        조회 파일 {rows.length}건
      </footer>
    </section>
  </div>
{/if}
