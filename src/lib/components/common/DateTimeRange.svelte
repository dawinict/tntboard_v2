<script lang="ts">
  export let startValue = "";
  export let endValue = "";
  export let startLabel = "시작 일시";
  export let endLabel = "종료 일시";
  export let required = false;
  export let className = "";

  const inputClassName = "min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm text-gray-100 shadow-sm transition focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:cursor-not-allowed";
</script>

<div class={`grid min-w-0 gap-3 sm:grid-cols-2 ${className}`}>
  <label class="block min-w-0 text-sm font-medium text-gray-100">
    <span class="mb-1.5 block">{startLabel}</span>
    <input
      type="datetime-local"
      class={inputClassName}
      bind:value={startValue}
      {required}
      step="60"
    />
  </label>
  <label class="block min-w-0 text-sm font-medium text-gray-100">
    <span class="mb-1.5 block">{endLabel}</span>
    <input
      type="datetime-local"
      class={inputClassName}
      bind:value={endValue}
      {required}
      step="60"
      min={startValue || undefined}
    />
  </label>
</div>
