<script lang="ts">
  type Props = { label: string; checked: boolean; onchange: (checked: boolean) => void }

  let { label, checked, onchange }: Props = $props()
</script>

<button
  type="button"
  role="switch"
  aria-checked={checked}
  aria-label={label}
  onclick={() => onchange(!checked)}
>
  <span></span>
</button>

<style>
  button {
    flex: none;
    width: 36px;
    height: 21px;
    border-radius: 11px;
    background: var(--switch);
    padding: 3px;
    position: relative;
  }

  button::before {
    content: '';
    position: absolute;
    inset: -8px;
  }

  button:hover {
    background: var(--mut);
  }

  span {
    display: block;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: var(--fg);
  }

  [aria-checked='true'] {
    background: var(--acc);
  }

  [aria-checked='true']:hover {
    background: var(--acc-hover);
  }

  [aria-checked='true'] span {
    margin-left: auto;
    background: var(--on-acc);
  }

  @media (forced-colors: active) {
    span {
      background: ButtonText !important;
    }
  }
</style>
