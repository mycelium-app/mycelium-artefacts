<script lang="ts" generics="Value extends string">
  type Props = {
    label: string
    value: Value
    options: { value: Value; label: string }[]
    onchange: (value: Value) => void
  }

  let { label, value, options, onchange }: Props = $props()
</script>

<span role="group" aria-label={label}>
  {#each options as option (option.value)}
    <button type="button" aria-pressed={option.value === value} onclick={() => onchange(option.value)}>
      {option.label}
    </button>
  {/each}
</span>

<style>
  span {
    display: inline-flex;
    background: var(--raise);
    border-radius: 9px;
    padding: 3px;
    gap: 2px;
  }

  button {
    height: 27px;
    padding: 0 11px;
    border-radius: 7px;
    font-size: 13px;
    color: var(--mut);
    white-space: nowrap;
  }

  button:hover {
    color: var(--fg);
  }

  [aria-pressed='true'] {
    background: var(--pop-hover);
    color: var(--fg);
  }

  @media (max-width: 720px) {
    button {
      height: 32px;
    }
  }
</style>
