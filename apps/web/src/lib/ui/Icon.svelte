<script lang="ts">
  import { type IconName, ICONS } from './icons'

  type Props = { name: IconName; size?: number; colour?: string | null | undefined; label?: string }

  let { name, size = 16, colour, label }: Props = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={name === 'check' ? 3 : 1.8}
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
  style:color={colour}
>
  {@html ICONS[name]}
</svg>

<style>
  svg {
    flex: none;
    display: block;
  }
</style>
