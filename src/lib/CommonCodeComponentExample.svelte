<script lang="ts">
  import { onMount } from "svelte";
  import {
    CommonCodeCascade,
    getCommonCodes,
    type CommonCode,
  } from "./components/common";

  let departmentCode = "";
  let businessCode = "";
  let codes: CommonCode[] = [];
  let errorMessage = "";

  $: selectedDepartment = codes.find(
    (code) => code.parent_cd === "divCd" && code.code_id === departmentCode,
  );
  $: selectedBusiness = codes.find(
    (code) => code.parent_cd === "bizDiv" && code.code_id === businessCode,
  );

  onMount(async () => {
    try {
      codes = await getCommonCodes();
    } catch (error) {
      errorMessage = error instanceof Error
        ? error.message
        : "공통 코드 정보를 불러오지 못했습니다.";
    }
  });
</script>

<div class="fit-page mx-auto w-11/12 p-3">
  <section class="fit-card rounded-lg bg-gray-700">
    <header class="border-b-2 border-gray-500 p-3">
      <h1 class="text-2xl tracking-tight text-yellow-100">공통 코드 연동 컴포넌트 예제</h1>
      <p class="mt-1 text-sm text-gray-300">
        상위 코드 선택에 따라 option_value1로 연결된 하위 코드를 표시하는 예제입니다.
      </p>
    </header>

    {#if errorMessage}
      <p class="m-3 rounded bg-red-100 p-3 text-red-800" role="alert">{errorMessage}</p>
    {/if}

    <div class="fit-panes grid gap-4 p-3 lg:grid-cols-2">
      <section class="space-y-4 rounded bg-gray-100 p-4 text-gray-800">
        <h2 class="text-lg font-semibold">컴포넌트 미리보기</h2>
        <CommonCodeCascade
          parentCategory="divCd"
          childCategory="bizDiv"
          parentLabel="부서 코드"
          childLabel="업무 코드"
          parentPlaceholder="부서를 선택하세요"
          childPlaceholder="업무를 선택하세요"
          bind:parentValue={departmentCode}
          bind:childValue={businessCode}
        />

        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-gray-300 pt-3 text-sm">
          <dt class="font-semibold">선택 부서</dt>
          <dd>{selectedDepartment ? `${selectedDepartment.code_nm} (${departmentCode})` : "선택 안 됨"}</dd>
          <dt class="font-semibold">선택 업무</dt>
          <dd>{selectedBusiness ? `${selectedBusiness.code_nm} (${businessCode})` : "선택 안 됨"}</dd>
          <dt class="font-semibold">연결 기준</dt>
          <dd>bizDiv.option_value1 = {departmentCode || "(부서 선택 전)"}</dd>
        </dl>
      </section>

      <section class="space-y-4 rounded bg-gray-100 p-4 text-gray-800">
        <h2 class="text-lg font-semibold">공통 코드 등록 규칙</h2>
        <p class="text-sm">
          두 코드는 각자 카테고리에 한 번씩만 등록합니다. 업무 코드의
          <code class="rounded bg-gray-200 px-1">option_value1</code>에는 연결할 부서의 코드 ID를 입력합니다.
        </p>
        <div class="overflow-auto">
          <table class="w-full border-collapse text-left text-sm">
            <thead class="bg-gray-300">
              <tr>
                <th class="example-cell">parent_cd</th>
                <th class="example-cell">code_id</th>
                <th class="example-cell">코드명</th>
                <th class="example-cell">option_value1</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="example-cell">divCd</td>
                <td class="example-cell">ADW</td>
                <td class="example-cell">데이터시스템</td>
                <td class="example-cell">-</td>
              </tr>
              <tr>
                <td class="example-cell">bizDiv</td>
                <td class="example-cell">TAA</td>
                <td class="example-cell">ADW A-SOR</td>
                <td class="example-cell">ADW</td>
              </tr>
            </tbody>
          </table>
        </div>
        <pre class="overflow-auto rounded bg-gray-800 p-3 text-sm text-gray-100"><code>&lt;CommonCodeCascade
  parentCategory="divCd"
  childCategory="bizDiv"
  linkField="option_value1"
  bind:parentValue=&#123;departmentCode&#125;
  bind:childValue=&#123;businessCode&#125;
/&gt;</code></pre>
        <p class="text-sm text-gray-600">
          상위 부서를 바꾸면 하위 업무 선택은 초기화됩니다. 이 컴포넌트는
          <code class="rounded bg-gray-200 px-1">src/lib/components/common</code>에서 재사용할 수 있습니다.
        </p>
      </section>
    </div>
  </section>
</div>

<style>
  .example-cell {
    border: 1px solid rgb(var(--c-line));
    padding: 0.5rem;
    vertical-align: middle;
  }
</style>
