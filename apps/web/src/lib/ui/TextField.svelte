<script lang="ts">
  type Props = {
    label: string
    value: string
    error?: string | undefined
    rows?: number
    maxlength?: number
    suffix?: string
    spellcheck?: boolean
    readonly?: boolean
  }

  let {
    label,
    value = $bindable(),
    error,
    rows,
    maxlength,
    suffix,
    spellcheck = true,
    readonly = false,
  }: Props = $props()

  const id = $props.id()
  const shared = $derived({
    id,
    maxlength,
    spellcheck,
    readonly,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  })
</script>

<div class="text-field">
  <label for={id}>{label}</label>
  {#if error}<p id="{id}-error" class="error" role="alert">{error}</p>{/if}
  {#if rows}
    <textarea {...shared} {rows} bind:value></textarea>
  {:else}
    <span class="box">
      <input {...shared} type="text" autocomplete="off" bind:value />
      {#if suffix}<span class="suffix">{suffix}</span>{/if}
    </span>
  {/if}
</div>

<style>
  .text-field {
    display: grid;
    gap: 7px;
  }

  label {
    font-size: 13px;
    font-weight: 550;
  }

  .box,
  textarea {
    background: var(--well);
    border-radius: 9px;
    min-height: 40px;
    padding: 10px 12px;
    font-size: 14px;
    line-height: 20px;
  }

  .box {
    display: flex;
    gap: 2px;
  }

  textarea {
    resize: vertical;
  }

  input {
    flex: 1;
    outline: none;
  }

  .box:focus-within,
  textarea:focus {
    outline: 2px solid var(--acc);
    outline-offset: 0;
  }

  .suffix {
    color: var(--mut);
  }

  .error {
    color: var(--danger);
    font-size: 13px;
    line-height: 19px;
  }

  :is(.box:has([aria-invalid]), textarea[aria-invalid]) {
    box-shadow: inset 0 0 0 1px var(--danger);
  }

  @media (max-width: 720px) {
    .box,
    textarea {
      font-size: 16px;
    }
  }
</style>
