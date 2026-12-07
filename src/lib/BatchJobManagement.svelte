<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import BatchJobList from "./BatchJobList.svelte";
  import BatchJobHistory from "./BatchJobHistory.svelte";

  export let initialView: "list" | "history" = "list";

  const dispatch = createEventDispatcher<{
    sourceAnalysis: { deptSeCd: string; bizSeCd: string; jobId: string };
  }>();

  let view: "list" | "history" = initialView;
  let selectedJobId = "";
  let previousInitialView = initialView;

  $: if (initialView !== previousInitialView) {
    previousInitialView = initialView;
    view = initialView;
    selectedJobId = "";
  }
</script>

{#if view === "list"}
  <BatchJobList
    on:openHistory={(event) => {
      selectedJobId = event.detail;
      view = "history";
    }}
  />
{:else}
  <BatchJobHistory
    initialJobId={selectedJobId}
    on:sourceAnalysis={(event) => dispatch("sourceAnalysis", event.detail)}
    on:back={() => {
      view = "list";
      selectedJobId = "";
    }}
  />
{/if}
