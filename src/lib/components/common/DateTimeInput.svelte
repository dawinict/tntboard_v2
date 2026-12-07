<script lang="ts">
  export let value = "";
  export let label = "";
  export let ariaLabel = "";
  export let required = false;
  export let disabled = false;
  export let min: string | undefined = undefined;
  export let max: string | undefined = undefined;
  export let step: number | "any" = 60;
  export let className = "min-h-10 w-full rounded-md border border-gray-500 bg-gray-700 px-3 py-2 text-sm text-gray-100 shadow-sm transition focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:cursor-not-allowed";
  export let invalid = false;
</script>

{#if label}
  <label class="block min-w-0 text-sm font-medium text-gray-100">
    <span class="mb-1.5 block">{label}</span>
    <input
      type="datetime-local"
      class={className}
      bind:value
      {required}
      {disabled}
      {min}
      {max}
      {step}
      aria-invalid={invalid}
      aria-label={ariaLabel || undefined}
      style={invalid ? "background-color: #ff205675;" : undefined}
    />
  </label>
{:else}
  <input
    type="datetime-local"
    class={className}
    bind:value
    {required}
    {disabled}
    {min}
    {max}
    {step}
    aria-invalid={invalid}
    aria-label={ariaLabel || undefined}
    style={invalid ? "background-color: #ff205675;" : undefined}
  />
{/if}
