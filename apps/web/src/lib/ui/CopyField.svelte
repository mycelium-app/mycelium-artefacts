<script lang="ts">
  import { copyText } from '../actions.svelte'
  import Icon from './Icon.svelte'

  let { label, value }: { label: string; value: string } = $props()

  const id = $props.id()
</script>

<div class="field">
  <span {id}>{label}</span>
  <div class="box">
    <output aria-labelledby={id}>{value}</output>
    <button
      type="button"
      class="icon-button"
      aria-label="Copy {label.toLowerCase()}"
      onclick={() => copyText(value, `${label} copied.`)}
    >
      <Icon name="copy" />
    </button>
  </div>
</div>

<style>
  .field {
    display: grid;
    gap: 7px;
    font-size: 13px;
    font-weight: 550;
  }

  .box {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 4px 4px 4px 12px;
    background: var(--well);
    border-radius: 9px;
    font-size: 14px;
    font-weight: 400;
  }

  output {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    line-height: 20px;
    user-select: all;
  }
</style>
