<script lang="ts">
  import { addressOf } from '../../lib/actions.svelte'
  import { library } from '../../lib/library.svelte'
  import type { ShownArtefact } from '../../lib/wire'
  import type { Source } from '../source.svelte'

  type Token = { token: string; name?: string; value: string }
  type System = {
    colors?: Token[] | null
    spacing?: Token[] | null
    radius?: Token[] | null
    type?: { token: string; name?: string; size: string }[] | null
    components?: { name?: string; html?: string }[] | null
  }

  let { artefact, source }: { artefact: ShownArtefact; source: Source } = $props()

  const system = $derived(source.value as System)
  const sizes = $derived([...(system.spacing ?? []), ...(system.radius ?? [])])
  const users = $derived(
    (library.artefacts ?? []).filter(({ designSystemId }) => designSystemId === artefact.id),
  )
  const sheet = $derived.by(() => {
    const values = [...(system.colors ?? []), ...sizes].map(({ token, value }) => `--${token}:${value};`)
    const type = (system.type ?? []).map(({ token, size }) => `--${token}:${size};`)

    return `<style>:root{${[...values, ...type].join('')}}</style>`
  })
</script>

<div class="scroll">
  {#if system.colors?.length}
    <section aria-label="Colour">
      <h2>Colour</h2>
      <ul class="swatches">
        {#each system.colors as { token, name, value } (token)}
          <li>
            <span class="swatch" style:background={value}></span>
            <div><b>{name ?? token}</b> <code>{value}</code></div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if sizes.length > 0}
    <section aria-label="Spacing and radius">
      <h2>Spacing and radius</h2>
      <ul class="sizes">
        {#each sizes as { token, value } (token)}<li><code>{token}</code> {value}</li>{/each}
      </ul>
    </section>
  {/if}
  {#if system.type?.length}
    <section aria-label="Type">
      <h2>Type</h2>
      <ul class="type">
        {#each system.type as { token, name, size } (token)}
          <li><span style:font-size={size}>{name ?? token}</span><code>{token} {size}</code></li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if system.components?.length}
    <section aria-label="Components">
      <h2>Components</h2>
      <div class="components">
        {#each system.components as { name = 'Component', html = '' }, index (index)}
          <figure>
            <iframe title={name} sandbox="" srcdoc="{sheet}{html}"></iframe>
            <figcaption>{name}</figcaption>
          </figure>
        {/each}
      </div>
    </section>
  {/if}
  {#if users.length > 0}
    <section aria-label="Used by">
      <h2>Used by</h2>
      <ul class="sizes">
        {#each users as { id, title } (id)}<li><a href={addressOf.artefact(id)}>{title}</a></li>{/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 24px 24px;
  }

  section {
    max-width: 960px;
    margin-bottom: 30px;
  }

  h2 {
    margin-bottom: 12px;
    font-size: 15px;
    font-weight: 650;
  }

  ul {
    list-style: none;
    padding: 0;
  }

  code {
    color: var(--mut);
    font: 12.5px/19px var(--mono);
    overflow-wrap: anywhere;
  }

  .swatches {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: 16px;
  }

  .swatches li {
    display: grid;
    background: var(--raise);
    border-radius: 10px;
    overflow: hidden;
  }

  .swatches div {
    display: grid;
    padding: 9px 12px;
  }

  .swatch {
    height: 64px;
  }

  b {
    font-weight: 550;
  }

  .sizes li {
    padding: 5px 0;
  }

  .sizes code {
    display: inline-block;
    min-width: 130px;
  }

  .type li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px 18px;
    padding: 6px 0;
  }

  .type span {
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  a {
    color: var(--acc);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .components {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: 16px;
  }

  iframe {
    width: 100%;
    height: 150px;
    border: 0;
    border-radius: 10px;
    background: #fff;
    color-scheme: light;
  }

  figcaption {
    color: var(--mut);
    font-size: 13px;
  }

  @media (max-width: 720px) {
    .scroll {
      padding: 2px 16px 24px;
    }
  }
</style>
