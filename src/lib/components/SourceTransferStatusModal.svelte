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
    class="pop-overlay"
    role="presentation"
    on:click={(event) => {
      if (event.target === event.currentTarget) close();
    }}
  >
    <section
      class="pop is-full"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-transfer-status-title"
    >
      <header>
        <div>
          <h2 id="source-transfer-status-title">{title}</h2>
          <p class="pop-sub">선택한 쉘과 하위 실제 파일 · 파일이관(t01) 최신 이력</p>
        </div>
        <button
          type="button"
          class="pop-close"
          aria-label="닫기"
          on:click={close}
        >×</button>
      </header>
      <div class="pop-body is-table">
        {#if loading}
          <p class="pop-none">이관 상태를 조회하고 있습니다...</p>
        {:else if errorMessage}
          <p class="pop-none is-error" role="alert">{errorMessage}</p>
        {:else if !rows.length}
          <p class="pop-none">조회할 소스 파일이 없습니다.</p>
        {:else}
          <table class="w-full">
            <thead>
              <tr>
                <th>최상위 쉘</th>
                <th>단계</th>
                <th>파일경로</th>
                <th>파일명</th>
                <th>확장자</th>
                <th>최종 이관일</th>
                <th>이관구분</th>
                <th>최종 회차</th>
              </tr>
            </thead>
            <tbody>
              {#each rows as row (`${row.root_id}:${row.file_path}:${row.file_name}:${row.file_ext}`)}
                <tr>
                  <td>{row.root_file_name}</td>
                  <td>{row.depth === 0 ? "최상위" : row.depth}</td>
                  <td class="break-all">{row.file_path}</td>
                  <td>{row.file_name}</td>
                  <td>{row.file_ext}</td>
                  <td class="whitespace-nowrap">{formatDate(row.latest_trns_dt)}</td>
                  <td>{row.latest_trns_se_nm ?? "-"}</td>
                  <td>{row.latest_trns_deg ?? "-"}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
      <footer class="pop-hint">
        조회 파일 {rows.length}건
      </footer>
    </section>
  </div>
{/if}
