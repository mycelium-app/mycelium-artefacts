<script lang="ts">
  type Props = {
    label: string
    value: string
    isReadOnly: boolean
    hasNumbers?: boolean
    badLine?: number | undefined
    onchange: (value: string) => void
  }

  let { label, value, isReadOnly, hasNumbers = false, badLine, onchange }: Props = $props()

  let field: HTMLTextAreaElement
  let gutter = $state<HTMLElement>()

  const lines = $derived(value.split('\n').length)

  export function goTo(line: number, column: number): void {
    const start = value
      .split('\n')
      .slice(0, line - 1)
      .reduce((total, text) => total + text.length + 1, 0)
    const at = start + Math.max(0, column - 1)
    field.focus()
    field.setSelectionRange(at, at)
  }

  function press(event: KeyboardEvent): void {
    if (event.key === 'Tab' && !event.shiftKey && !isReadOnly) {
      event.preventDefault()
      document.execCommand('insertText', false, '  ')
    }
  }
</script>

<div class="code">
  {#if hasNumbers}
    <div class="gutter" bind:this={gutter} aria-hidden="true">
      {#each { length: lines }, index (index)}
        <div class={{ bad: index + 1 === badLine }}>{index + 1}</div>
      {/each}
    </div>
  {/if}
  <textarea
    bind:this={field}
    {value}
    aria-label={label}
    aria-invalid={badLine ? 'true' : undefined}
    readonly={isReadOnly}
    spellcheck="false"
    autocapitalize="off"
    wrap={hasNumbers ? 'off' : 'soft'}
    oninput={(event) => onchange(event.currentTarget.value)}
    onscroll={() => {
      if (gutter) {
        gutter.scrollTop = field.scrollTop
      }
    }}
    onkeydown={press}></textarea>
</div>

<style>
  .code {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    background: var(--code);
    font: 12.5px/20px var(--mono);
  }

  .gutter {
    flex: none;
    overflow: hidden;
    padding: 14px 0 14px 14px;
    text-align: right;
    color: var(--mut);
    user-select: none;
  }

  .bad {
    color: var(--danger);
    font-weight: 700;
  }

  textarea {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 14px 16px;
    resize: none;
    tab-size: 2;
  }

  textarea:focus-visible {
    outline-offset: -2px;
  }

  @media (max-width: 720px) {
    .code {
      font-size: 16px;
      line-height: 24px;
    }
  }
</style>
