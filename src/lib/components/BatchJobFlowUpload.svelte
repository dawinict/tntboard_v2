<script lang="ts">
  // =============================================================
  // BatchJobFlowUpload.svelte — 배치 선후행의 "파일 업로드" 버튼
  //   CSV 형식의 .dat 파일을 고르면 서버가 LOAD DATA 로 batch_job_flow 에 넣습니다.
  //   서버: servers/model/tbatchJobFlowUpload.js (첫 줄 제목 목록도 그 파일의 "설정"에 있음)
  // =============================================================
  import { rooturl } from "../../aqtstore";

  export let disabled = false;
  export let onUpload: (task: () => Promise<string>) => void; // 화면이 처리 중 표시와 오류 표시를 맡음

  let fileInput: HTMLInputElement;

  const confirmMessage = (fileName: string) =>
    `${fileName} 파일을 배치 선후행에 넣을까요?\n\n이미 있는 작업(수행시스템과 작업명이 같은 것)은 파일 값으로 바뀌고, 되돌릴 수 없어요.\n파일에 없는 작업은 그대로 둡니다.`;

  async function upload(file: File): Promise<string> {
    const response = await fetch(`${$rooturl}/batchchain/jobflow/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? "업로드에 실패했습니다. 서버가 켜져 있는지 확인해 주세요.");
    const ignored = body.ignoredTitles.length ? ` 저장할 곳이 없어 뺀 칸: ${body.ignoredTitles.join(", ")}` : "";
    return `${file.name}: 새로 넣은 작업 ${body.addedCount}건, 바뀐 작업 ${body.replacedCount}건.${ignored}`;
  }

  function chooseFile() {
    const file = fileInput.files?.[0];
    fileInput.value = ""; // 같은 파일을 고쳐서 다시 골라도 동작하게 비움
    if (!file) return;
    if (confirm(confirmMessage(file.name))) onUpload(() => upload(file));
  }
</script>

<input bind:this={fileInput} class="hidden" type="file" accept=".dat" aria-label="업로드할 파일" on:change={chooseFile} />
<button type="button" class="q-btn" title="첫 줄이 엑셀 제목인 CSV 형식의 .dat 파일" {disabled} on:click={() => fileInput.click()}>파일 업로드</button>
