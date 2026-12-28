<script lang="ts">
  import { tick } from "svelte";
  import { rooturl } from "../../aqtstore";

  type SearchMatch = {
    lineIndex: number;
    lineNumber: number;
    start: number;
    end: number;
    index: number;
  };

  type SearchSegment = {
    text: string;
    isMatch: boolean;
    isActive: boolean;
  };

  export let open = false;
  export let logId: number | string | null = null;
  export let fileName = "";
  export let fileExt = "";

  let fileContent: string | null = null;
  let loading = false;
  let errorMessage = "";
  let loadedLogId = "";
  let requestSequence = 0;
  let searchQuery = "";
  let activeMatchIndex = 0;
  let contentElement: HTMLDivElement;
  $: sourceLines = fileContent?.split(/\r?\n/) ?? [];
  $: searchMatches = findSearchMatches(sourceLines, searchQuery);
  $: matchesByLine = groupMatchesByLine(sourceLines.length, searchMatches);
  $: matchingLines = getMatchingLines(searchMatches);

  $: if (open && logId !== null && String(logId) !== loadedLogId) {
    loadContent(String(logId));
  }

  async function loadContent(id: string) {
    const currentRequest = ++requestSequence;
    loadedLogId = id;
    loading = true;
    errorMessage = "";
    fileContent = null;
    searchQuery = "";
    activeMatchIndex = 0;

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

  function findSearchMatches(lines: string[], query: string): SearchMatch[] {
    if (!query) return [];

    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matcher = new RegExp(escapedQuery, "gi");
    const matches: SearchMatch[] = [];

    lines.forEach((line, lineIndex) => {
      matcher.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = matcher.exec(line)) !== null) {
        matches.push({
          lineIndex,
          lineNumber: lineIndex + 1,
          start: match.index,
          end: match.index + match[0].length,
          index: matches.length
        });
      }
    });

    return matches;
  }

  function groupMatchesByLine(lineCount: number, matches: SearchMatch[]) {
    const grouped: SearchMatch[][] = Array.from({ length: lineCount }, () => []);
    matches.forEach((match) => grouped[match.lineIndex].push(match));
    return grouped;
  }

  function getMatchingLines(matches: SearchMatch[]) {
    const lines = new Map<number, number>();
    matches.forEach((match) => {
      if (!lines.has(match.lineNumber)) lines.set(match.lineNumber, match.index);
    });
    return Array.from(lines, ([lineNumber, matchIndex]) => ({ lineNumber, matchIndex }));
  }

  function getLineSegments(line: string, matches: SearchMatch[]): SearchSegment[] {
    if (!matches.length) {
      return [{ text: line || " ", isMatch: false, isActive: false }];
    }

    const segments: SearchSegment[] = [];
    let cursor = 0;
    matches.forEach((match) => {
      if (match.start > cursor) {
        segments.push({
          text: line.slice(cursor, match.start),
          isMatch: false,
          isActive: false
        });
      }
      segments.push({
        text: line.slice(match.start, match.end),
        isMatch: true,
        isActive: match.index === activeMatchIndex
      });
      cursor = match.end;
    });
    if (cursor < line.length) {
      segments.push({
        text: line.slice(cursor),
        isMatch: false,
        isActive: false
      });
    }

    return segments;
  }

  async function selectMatch(index: number) {
    if (!searchMatches.length) return;
    activeMatchIndex = (index + searchMatches.length) % searchMatches.length;
    await tick();
    const lineNumber = searchMatches[activeMatchIndex].lineNumber;
    contentElement
      ?.querySelector(`[data-line-number="${lineNumber}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function handleSearchInput() {
    activeMatchIndex = 0;
    if (searchQuery) {
      tick().then(() => selectMatch(0));
    }
  }

  function close() {
    open = false;
    loadedLogId = "";
    loading = false;
    requestSequence += 1;
    searchQuery = "";
    activeMatchIndex = 0;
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
      class="pop is-full h-[calc(80*var(--vh))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-file-content-title"
    >
      <header>
        <h2 id="source-file-content-title">
          {fileName} ({fileExt})
        </h2>
        <button
          type="button"
          class="pop-close"
          aria-label="닫기"
          on:click={close}
        >×</button>
      </header>
      <div class="pop-body is-source">
        {#if loading}
          <p class="pop-none">파일 내용을 조회하고 있습니다...</p>
        {:else if errorMessage}
          <p class="pop-none is-error" role="alert">{errorMessage}</p>
        {:else if fileContent === null}
          <p class="pop-none">저장된 파일 내용이 없습니다.</p>
        {:else}
          <div class="pop-find">
            <label for="source-file-search" class="sr-only">검색</label>
            <input
              id="source-file-search"
              type="search"
              placeholder="파일 내용 검색"
              bind:value={searchQuery}
              on:input={handleSearchInput}
            />
            <div class="ml-auto flex items-center gap-2 text-sm" aria-live="polite">
              {#if searchQuery}
                {#if searchMatches.length}
                  <span>
                    총 {searchMatches.length}건 / {matchingLines.length}줄 ·
                    {activeMatchIndex + 1}/{searchMatches.length}번째 ·
                    {searchMatches[activeMatchIndex]?.lineNumber}행
                  </span>
                {:else}
                  <span>총 0건</span>
                {/if}
              {/if}
              <button
                type="button"
                class="pop-btn is-small"
                aria-label="이전 검색 결과"
                disabled={!searchMatches.length}
                on:click={() => selectMatch(activeMatchIndex - 1)}
              >이전</button>
              <button
                type="button"
                class="pop-btn is-small"
                aria-label="다음 검색 결과"
                disabled={!searchMatches.length}
                on:click={() => selectMatch(activeMatchIndex + 1)}
              >다음</button>
            </div>
          </div>
          <div class={`flex min-h-0 flex-1 gap-3 ${searchQuery ? "flex-col md:flex-row" : ""}`}>
            <div
              bind:this={contentElement}
              class="min-h-0 min-w-0 flex-1 overflow-auto rounded-2xl bg-gray-950 p-4 font-mono text-sm text-gray-100"
            >
              {#each sourceLines as line, i}
                <div
                  class={`flex hover:bg-gray-800/60 ${matchesByLine[i]?.length ? "bg-yellow-950/30" : ""}`}
                  data-line-number={i + 1}
                >
                  <span class="w-12 shrink-0 select-none border-r border-gray-800 pr-3 text-right text-gray-500">
                    {i + 1}
                  </span>
                  <span class="whitespace-pre pl-3">
                    {#each getLineSegments(line, matchesByLine[i] ?? []) as segment}
                      <span class={segment.isMatch ? (segment.isActive ? "rounded bg-orange-400 text-gray-950" : "rounded bg-yellow-300 text-gray-950") : ""}>{segment.text}</span>
                    {/each}
                  </span>
                </div>
              {/each}
            </div>
            {#if searchQuery}
              <aside
                class="flex max-h-40 w-full shrink-0 flex-col overflow-hidden rounded-2xl bg-gray-950 text-gray-900 md:max-h-none md:w-72"
                aria-label="검색 결과 목록"
              >
                <h3 class="flex shrink-0 items-center justify-between px-4 py-3 text-sm font-semibold">
                  <span>검색 결과</span>
                  <span>{searchMatches.length}건 · {matchingLines.length}줄</span>
                </h3>
                {#if matchingLines.length}
                  <div class="min-h-0 flex-1 divide-y divide-gray-200 overflow-auto">
                    {#each matchingLines as resultLine}
                      <button
                        type="button"
                        class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-sky-50"
                        on:click={() => selectMatch(resultLine.matchIndex)}
                      >
                        <span class="shrink-0 rounded bg-gray-100 px-2 py-1 font-medium text-gray-700">
                          {resultLine.lineNumber}행
                        </span>
                        <span class="min-w-0 break-all rounded bg-yellow-200 px-2 py-1 text-gray-900">
                          {searchQuery}
                        </span>
                      </button>
                    {/each}
                  </div>
                {:else}
                  <p class="p-4 text-center text-sm text-gray-500">검색 결과가 없습니다.</p>
                {/if}
              </aside>
            {/if}
          </div>
        {/if}
      </div>
    </section>
  </div>
{/if}
