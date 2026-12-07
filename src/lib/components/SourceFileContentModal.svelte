<script lang="ts">
  import { rooturl } from "../../aqtstore";

  export let open = false;
  export let logId: number | string | null = null;
  export let fileName = "";
  export let fileExt = "";

  let fileContent: string | null = null;
  let loading = false;
  let errorMessage = "";
  let loadedLogId = "";
  let requestSequence = 0;

  $: if (open && logId !== null && String(logId) !== loadedLogId) {
    loadContent(String(logId));
  }

  async function loadContent(id: string) {
    const currentRequest = ++requestSequence;
    loadedLogId = id;
    loading = true;
    errorMessage = "";
    fileContent = null;

    try {
      const response = await fetch(
        `${$rooturl}/dependencytrace/file-content/${encodeURIComponent(id)}`
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || response.statusText);
      if (currentRequest === requestSequence && open && String(logId) === id) {
        fileContent = (body as { file_content: string | null }).file_content;
      }
    } catch (error) {
      if (currentRequest === requestSequence && open && String(logId) === id) {
        errorMessage = error instanceof Error
          ? error.message
          : "소스 파일 내용 조회에 실패했습니다.";
      }
    } finally {
      if (currentRequest === requestSequence && open && String(logId) === id) {
        loading = false;
      }
    }
  }

  function close() {
    open = false;
    loadedLogId = "";
    loading = false;
    requestSequence += 1;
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
      class="flex h-[75vh] max-h-[90vh] w-full max-w-7xl flex-col overflow-hidden rounded-lg bg-white text-gray-900 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-file-content-title"
    >
      <header class="flex shrink-0 items-center justify-between gap-4 border-b border-gray-300 p-4">
        <h2 id="source-file-content-title" class="min-w-0 break-all text-xl font-semibold">
          {fileName} ({fileExt})
        </h2>
        <button
          type="button"
          class="shrink-0 rounded border border-gray-400 px-4 py-2 hover:bg-gray-100"
          on:click={close}
        >닫기</button>
      </header>
      <div class="flex min-h-0 flex-1 flex-col p-4">
        {#if loading}
          <p class="p-8 text-center text-gray-600">파일 내용을 조회하고 있습니다...</p>
        {:else if errorMessage}
          <p class="p-8 text-center text-red-700" role="alert">{errorMessage}</p>
        {:else if fileContent === null}
          <p class="p-8 text-center text-gray-600">저장된 파일 내용이 없습니다.</p>
        {:else}
          <pre class="min-h-0 flex-1 overflow-auto whitespace-pre rounded bg-gray-950 p-4 font-mono text-sm text-gray-100">{fileContent}</pre>
        {/if}
      </div>
    </section>
  </div>
{/if}
