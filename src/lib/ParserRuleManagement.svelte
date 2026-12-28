<script lang="ts">
  import { onMount } from "svelte";
  import { rooturl } from "../aqtstore";
  import {
    CommonCodeCheckboxGroup,
    CommonCodeSelect,
    getCommonCodes,
    type CommonCode,
  } from "./components/common";

  type ParserRule = {
    rule_id: number;
    rule_name: string;
    target_ext: string;
    search_keyword: string;
    ref_type: string;
    is_active: "Y" | "N";
    description: string | null;
    created_at: string;
  };
  type RuleForm = {
    rule_name: string;
    target_ext: string[];
    search_keyword: string;
    ref_type: string;
    is_active: "Y" | "N";
    description: string;
  };

  const emptyForm = (): RuleForm => ({
    rule_name: "",
    target_ext: [],
    search_keyword: "",
    ref_type: "",
    is_active: "Y",
    description: "",
  });

  let rules: ParserRule[] = [];
  let extensionCodes: CommonCode[] = [];
  let resultTypeCodes: CommonCode[] = [];
  let form = emptyForm();
  let searchText = "";
  let selectedRuleId: number | null = null;
  let loading = false;
  let saving = false;
  let errorMessage = "";
  let successMessage = "";

  $: filteredRules = rules.filter((rule) => {
    const query = searchText.trim().toLocaleLowerCase();
    return !query || [
      rule.rule_name,
      rule.target_ext,
      rule.search_keyword,
      rule.ref_type,
      rule.description ?? "",
    ].some((value) => value.toLocaleLowerCase().includes(query));
  });

  async function requestJson(url: string, init?: RequestInit) {
    const response = await fetch(url, init);
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.message || `요청 실패 (${response.status})`);
    }
    return body;
  }

  async function refreshPageData() {
    const errors: string[] = [];
    try {
      const codeRows = await getCommonCodes();
      const activeCodes = codeRows.filter((code) => code.use_yn === "Y");
      extensionCodes = activeCodes.filter((code) => code.parent_cd === "trgExt");
      resultTypeCodes = activeCodes.filter((code) => code.parent_cd === "parsRsltType");
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "공통 코드 조회에 실패했습니다.");
    }

    try {
      rules = await requestJson(`${$rooturl}/parserules`) as ParserRule[];
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "파서 룰 조회에 실패했습니다.");
    }

    if (errors.length) throw new Error(errors.join(" "));
  }

  async function loadPageData() {
    loading = true;
    errorMessage = "";
    try {
      await refreshPageData();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "파서 룰 화면 정보를 조회하지 못했습니다.";
    } finally {
      loading = false;
    }
  }

  function startNewRule() {
    selectedRuleId = null;
    form = emptyForm();
    errorMessage = "";
    successMessage = "";
  }

  function editRule(rule: ParserRule) {
    selectedRuleId = rule.rule_id;
    form = {
      rule_name: rule.rule_name,
      target_ext: rule.target_ext.split(",").map((extension) => extension.trim()).filter(Boolean),
      search_keyword: rule.search_keyword,
      ref_type: rule.ref_type,
      is_active: rule.is_active,
      description: rule.description ?? "",
    };
    errorMessage = "";
    successMessage = "";
  }

  function resultTypeName(codeId: string) {
    return resultTypeCodes.find((code) => code.code_id === codeId)?.code_nm ?? codeId;
  }

  function extensionNames(extensionList: string) {
    return extensionList.split(",").map((id) => {
      const code = extensionCodes.find((item) => item.code_id === id.trim());
      return code ? code.code_id : id.trim();
    }).filter(Boolean).join(", ");
  }

  async function saveRule() {
    if (!form.rule_name.trim() || !form.search_keyword.trim() ||
        !form.ref_type || !form.target_ext.length) {
      errorMessage = "룰 명칭, 대상 확장자, 탐색 키워드, 결과 타입을 모두 입력해 주세요.";
      successMessage = "";
      return;
    }

    saving = true;
    errorMessage = "";
    successMessage = "";
    try {
      const isEditing = selectedRuleId !== null;
      const url = isEditing
        ? `${$rooturl}/parserules/${selectedRuleId}`
        : `${$rooturl}/parserules`;
      await requestJson(url, {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      startNewRule();
      successMessage = isEditing ? "룰을 수정했습니다." : "룰을 등록했습니다.";
      try {
        await refreshPageData();
      } catch (error) {
        errorMessage = `저장했지만 목록 갱신에 실패했습니다: ${
          error instanceof Error ? error.message : "알 수 없는 오류"
        }`;
        successMessage = "";
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "파서 룰 저장에 실패했습니다.";
    } finally {
      saving = false;
    }
  }

  async function deleteRule(rule: ParserRule) {
    if (!confirm(`'${rule.rule_name}' 룰을 삭제하시겠습니까?`)) return;
    errorMessage = "";
    successMessage = "";
    try {
      await requestJson(`${$rooturl}/parserules/${rule.rule_id}`, { method: "DELETE" });
      if (selectedRuleId === rule.rule_id) startNewRule();
      successMessage = "룰을 삭제했습니다.";
      try {
        await refreshPageData();
      } catch (error) {
        errorMessage = `삭제했지만 목록 갱신에 실패했습니다: ${
          error instanceof Error ? error.message : "알 수 없는 오류"
        }`;
        successMessage = "";
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : "파서 룰 삭제에 실패했습니다.";
    }
  }

  onMount(loadPageData);
</script>

<div class="fit-page mx-auto w-11/12 p-3">
  <section class="fit-card rounded-lg bg-gray-700">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b-2 border-gray-500 p-3">
      <div>
        <h1 class="text-2xl tracking-tight text-yellow-100">코드 분석룰 관리</h1>
        <p class="mt-1 text-sm text-gray-300">스마트 파싱에 사용할 키워드와 결과 유형을 관리합니다.</p>
      </div>
      <button class="parser-button" on:click={startNewRule}>신규 등록</button>
    </header>

    {#if errorMessage}
      <p class="mx-3 mt-3 rounded bg-red-100 p-3 text-red-800" role="alert">{errorMessage}</p>
    {/if}
    {#if successMessage}
      <p class="mx-3 mt-3 rounded bg-green-100 p-3 text-green-800" role="status">{successMessage}</p>
    {/if}

    <div class="fit-panes grid gap-4 p-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(380px,1fr)]">
      <section class="fit-card min-w-0 rounded bg-gray-100 p-3 text-gray-800">
        <h2 class="text-lg font-semibold">룰 목록</h2>
        <div class="q-bar">
          <input
            class="q-search"
            type="search"
            aria-label="검색어"
            bind:value={searchText}
            placeholder="룰명, 키워드, 결과 타입 검색"
          />
        </div>

        <div class="fit-body">
          <table class="w-full border-collapse text-left text-sm">
            <thead class="sticky top-0 bg-gray-300">
              <tr>
                <th class="parser-cell text-center">No</th>
                <th class="parser-cell">룰 명칭</th>
                <th class="parser-cell">대상 확장자</th>
                <th class="parser-cell">탐색 키워드</th>
                <th class="parser-cell">결과 타입</th>
                <th class="parser-cell text-center">사용</th>
                <th class="parser-cell text-center">관리</th>
              </tr>
            </thead>
            <tbody>
              {#if loading}
                <tr><td class="parser-cell text-center" colspan="7">조회 중...</td></tr>
              {:else if filteredRules.length === 0}
                <tr><td class="parser-cell text-center text-gray-500" colspan="7">등록된 룰이 없습니다.</td></tr>
              {:else}
                {#each filteredRules as rule, index (rule.rule_id)}
                  <tr class="hover:bg-blue-50 {selectedRuleId === rule.rule_id ? 'bg-blue-100' : ''}">
                    <td class="parser-cell text-center">{index + 1}</td>
                    <td class="parser-cell">{rule.rule_name}</td>
                    <td class="parser-cell whitespace-nowrap">{extensionNames(rule.target_ext)}</td>
                    <td class="parser-cell max-w-48 break-all">{rule.search_keyword}</td>
                    <td class="parser-cell whitespace-nowrap">{resultTypeName(rule.ref_type)}</td>
                    <td class="parser-cell text-center">{rule.is_active}</td>
                    <td class="parser-cell whitespace-nowrap text-center">
                      <button class="parser-action" on:click|stopPropagation={() => editRule(rule)}>수정</button>
                      <button class="parser-action ml-1" on:click|stopPropagation={() => deleteRule(rule)}>삭제</button>
                    </td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded bg-gray-100 p-4 text-gray-800">
        <h2 class="mb-4 text-lg font-semibold">{selectedRuleId === null ? "룰 등록" : "룰 수정"}</h2>
        {#if !extensionCodes.length || !resultTypeCodes.length}
          <p class="mb-3 rounded bg-yellow-100 p-3 text-sm text-yellow-900" role="status">
            공통 코드 그룹(trgExt, parsRsltType)에 사용 가능한 코드가 있는지 확인해 주세요.
          </p>
        {/if}
        <form class="space-y-4" on:submit|preventDefault={saveRule}>
          <label class="block text-sm font-semibold">
            룰 명칭 <span class="text-red-600">*</span>
            <input class="parser-input mt-1 w-full" bind:value={form.rule_name} maxlength="100" required />
          </label>

          <fieldset>
            <legend class="text-sm font-semibold">대상 확장자 <span class="text-red-600">*</span></legend>
            <div class="mt-2">
              <CommonCodeCheckboxGroup parentCd="trgExt" bind:value={form.target_ext} />
            </div>
          </fieldset>

          <label class="block text-sm font-semibold">
            탐색 키워드 <span class="text-red-600">*</span>
            <input
              class="parser-input mt-1 w-full"
              bind:value={form.search_keyword}
              maxlength="100"
              placeholder="예: .outfile1, LOAD TABLE, prj_nm"
              required
            />
            <span class="mt-1 block font-normal text-gray-500">키워드 뒤의 = 다음 값은 따옴표 여부에 따라 자동 추출됩니다.</span>
          </label>

          <label class="block text-sm font-semibold">
            결과 타입 <span class="text-red-600">*</span>
            <CommonCodeSelect
              parentCd="parsRsltType"
              bind:value={form.ref_type}
              placeholder="결과 타입 선택"
              className="parser-input mt-1 w-full"
              required={true}
            />
          </label>

          <fieldset>
            <legend class="text-sm font-semibold">사용 여부</legend>
            <div class="mt-2 flex gap-5">
              <label class="flex items-center gap-2">
                <input type="radio" name="parser-rule-active" value="Y" bind:group={form.is_active} />
                Y
              </label>
              <label class="flex items-center gap-2">
                <input type="radio" name="parser-rule-active" value="N" bind:group={form.is_active} />
                N
              </label>
            </div>
          </fieldset>

          <label class="block text-sm font-semibold">
            설명
            <textarea class="parser-input mt-1 min-h-24 w-full" bind:value={form.description} maxlength="255"></textarea>
          </label>

          <div class="flex justify-end gap-2 border-t border-gray-300 pt-3">
            <button type="button" class="parser-button secondary" on:click={startNewRule}>취소</button>
            <button
              type="submit"
              class="parser-button primary"
              disabled={saving || loading || !extensionCodes.length || !resultTypeCodes.length}
            >
              {saving ? "저장 중..." : "저장"}
            </button>
          </div>
        </form>
      </section>
    </div>
  </section>
</div>

<style>
  .parser-input {
    min-height: 2.5rem;
    border: 1px solid transparent;
    border-radius: 0.625rem;
    background: rgb(var(--c-field));
    padding: 0.5rem 0.75rem;
    color: rgb(var(--c-ink));
  }

  .parser-button,
  .parser-action {
    min-height: 2.25rem;
    border: 1px solid transparent;
    border-radius: 0.625rem;
    background: rgb(var(--c-button));
    padding: 0.375rem 0.75rem;
    color: rgb(var(--c-ink));
    font-weight: 600;
  }

  .parser-button:hover:not(:disabled),
  .parser-action:hover {
    background: rgb(var(--c-button-hover));
  }

  .parser-button.primary {
    border-color: #3182f6;
    background: #3182f6;
    color: #fff;
  }

  .parser-button.primary:hover:not(:disabled) {
    background: #2272eb;
  }

  .parser-button.secondary {
    background: rgb(var(--c-button));
    color: rgb(var(--c-ink));
  }

  .parser-button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .parser-action {
    min-height: 1.75rem;
    padding: 0.125rem 0.5rem;
  }

  .parser-cell {
    border: 1px solid rgb(var(--c-line));
    padding: 0.5rem;
    vertical-align: middle;
  }
</style>
