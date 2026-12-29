<script lang="ts">
  import Icon from '../../lib/ui/Icon.svelte'
  import type { Source } from '../source.svelte'
  import { addKeyframe, clockOf, frameAt, type Layer, removeKeyframe, sceneOf } from './scenes'

  let { source }: { source: Source } = $props()

  let time = $state(0)
  let isPlaying = $state(false)
  let picked = $state<string>()

  const scene = $derived(sceneOf(source.value))
  const chosen = $derived(scene.layers.find(({ id }) => id === picked) ?? scene.layers[0])
  const here = $derived(chosen?.keyframes?.find(({ t }) => t === Math.round(time)))
  const share = (value: number, whole: number) => `${(value / whole) * 100}%`

  function show(at: number): void {
    isPlaying = false
    time = at
  }

  function play(): void {
    time = time >= scene.duration ? 0 : time
    isPlaying = !isPlaying
  }

  $effect(() => {
    if (!isPlaying) {
      return undefined
    }

    let last = performance.now()
    let request = requestAnimationFrame(function step(now) {
      time = Math.min(scene.duration, time + now - last)
      last = now

      if (time >= scene.duration) {
        isPlaying = false
      } else {
        request = requestAnimationFrame(step)
      }
    })

    return () => cancelAnimationFrame(request)
  })
</script>

{#snippet drawn(layer: Layer)}
  {const frame = $derived(frameAt(layer, time))}
  <div
    class="layer"
    style:left={share(frame.x, scene.width)}
    style:top={share(frame.y, scene.height)}
    style:width={share(frame.w, scene.width)}
    style:height={share(frame.h, scene.height)}
    style:opacity={frame.opacity}
    style:rotate="{frame.rotation}deg"
    style:background={layer.shape === 'text' ? undefined : (layer.fill ?? '#a9c4ff')}
    style:color={layer.fill ?? '#ecedf0'}
    style:border-radius={layer.shape === 'ellipse' ? '50%' : undefined}
    style:font-size="{(frame.h / scene.width) * 70}cqw"
  >
    {layer.shape === 'text' ? (layer.text ?? layer.name) : ''}
  </div>
{/snippet}

<div class="motion">
  <div class="room">
    <div
      class="stage"
      role="img"
      aria-label="Scene at {clockOf(time)}"
      style:background={scene.background}
      style:aspect-ratio="{scene.width} / {scene.height}"
      style:max-width="calc(100cqh * {scene.width / scene.height})"
    >
      {#each scene.layers as layer (layer.id)}{@render drawn(layer)}{/each}
    </div>
  </div>
  <div class="controls">
    <button type="button" class="icon-button" aria-label="Back to the start" onclick={() => show(0)}>
      <Icon name="start" size={17} />
    </button>
    <button type="button" class="icon-button" aria-label={isPlaying ? 'Pause' : 'Play'} onclick={play}>
      <Icon name={isPlaying ? 'pause' : 'play'} size={17} />
    </button>
    <output>{clockOf(time)} / {clockOf(scene.duration)}</output>
    <input
      type="range"
      aria-label="Time"
      aria-valuetext={clockOf(time)}
      min="0"
      max={scene.duration}
      step="10"
      value={time}
      oninput={(event) => show(Number(event.currentTarget.value))}
    />
    {#if !source.isReadOnly && chosen}
      {const { id } = $derived(chosen)}
      {#if here}
        {const { t } = $derived(here)}
        <button type="button" class="button" onclick={() => source.edit(removeKeyframe(scene, id, t))}>
          Remove keyframe
        </button>
      {:else}
        <button type="button" class="button" onclick={() => source.edit(addKeyframe(scene, id, time))}>
          Add keyframe
        </button>
      {/if}
    {/if}
  </div>
  <ul aria-label="Layers">
    {#each scene.layers as layer (layer.id)}
      <li>
        <button
          type="button"
          class="name"
          aria-pressed={layer.id === chosen?.id}
          onclick={() => (picked = layer.id)}
        >
          {layer.name}
        </button>
        <div class="track">
          <div class="playhead" style:left={share(time, scene.duration)}></div>
          {#each layer.keyframes ?? [] as keyframe (keyframe.t)}
            <button
              type="button"
              class="keyframe"
              aria-label="{layer.name}, keyframe at {clockOf(keyframe.t)}"
              style:left={share(keyframe.t, scene.duration)}
              onclick={() => {
                picked = layer.id
                show(keyframe.t)
              }}
            ></button>
          {/each}
        </div>
      </li>
    {/each}
  </ul>
</div>

<style>
  .motion {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .room {
    flex: 1;
    min-height: 120px;
    margin: 0 24px;
    container-type: size;
    display: grid;
    place-items: center;
  }

  .stage {
    position: relative;
    width: 100%;
    overflow: hidden;
    container-type: inline-size;
  }

  .layer {
    position: absolute;
    line-height: 1.2;
    white-space: pre-wrap;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 12px 24px;
  }

  output {
    margin: 0 8px;
    color: var(--soft);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  input {
    flex: 1;
    accent-color: var(--acc);
    cursor: pointer;
  }

  ul {
    flex: none;
    max-height: 34%;
    overflow-y: auto;
    list-style: none;
    padding: 6px 24px 20px;
    background: var(--side);
  }

  li {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    align-items: center;
    gap: 14px;
    height: 36px;
  }

  .name {
    height: 30px;
    padding: 0 10px;
    border-radius: 7px;
    font-size: 13px;
    color: var(--soft);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .name:hover {
    background: var(--hover);
  }

  .name[aria-pressed='true'] {
    background: var(--sel);
    color: var(--fg);
  }

  .track {
    position: relative;
    height: 4px;
    margin: 0 12px;
    border-radius: 2px;
    background: var(--raise);
  }

  .playhead {
    position: absolute;
    top: -16px;
    width: 1px;
    height: 36px;
    background: var(--acc);
  }

  .keyframe {
    position: absolute;
    top: -10px;
    width: 24px;
    height: 24px;
    margin-left: -12px;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }

  .keyframe::before {
    content: '';
    width: 10px;
    height: 10px;
    rotate: 45deg;
    background: var(--acc);
  }

  .keyframe:hover::before {
    background: var(--fg);
  }

  @media (max-width: 720px) {
    .room {
      margin: 0 14px;
    }

    .controls {
      flex-wrap: wrap;
      padding: 8px 14px;
    }

    .controls .button {
      margin-left: auto;
    }

    input {
      flex: 1 0 100%;
      order: 1;
      height: 32px;
    }

    ul {
      padding: 6px 14px 20px;
    }

    li {
      grid-template-columns: 96px minmax(0, 1fr);
      height: 44px;
    }
  }
</style>
