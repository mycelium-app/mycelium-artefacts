export type Frame = { x: number; y: number; w: number; h: number; opacity: number; rotation: number }
export type Keyframe = { t: number } & Partial<Frame>
export type Layer = Partial<Frame> & {
  id: string
  name: string
  shape: 'rect' | 'ellipse' | 'text'
  text?: string
  fill?: string
  keyframes?: Keyframe[]
}
export type Scene = {
  duration: number
  width: number
  height: number
  background: string
  layers: Layer[]
}

const PLAIN: Frame = { x: 0, y: 0, w: 100, h: 100, opacity: 1, rotation: 0 }
const FIELDS = Object.keys(PLAIN) as (keyof Frame)[]

export function sceneOf(value: unknown): Scene {
  return { width: 1280, height: 720, background: '#101418', ...(value as Pick<Scene, 'duration' | 'layers'>) }
}

export function frameAt(layer: Layer, time: number): Frame {
  const base = Object.fromEntries(FIELDS.map((field) => [field, layer[field] ?? PLAIN[field]])) as Frame
  const keyframes = (layer.keyframes ?? []).toSorted((a, b) => a.t - b.t)
  const after = keyframes.find(({ t }) => t >= time) ?? keyframes.at(-1)
  const before = keyframes.findLast(({ t }) => t <= time) ?? after

  if (!before || !after) {
    return base
  }

  const share = after.t === before.t ? 0 : (time - before.t) / (after.t - before.t)

  return Object.fromEntries(
    FIELDS.map((field) => {
      const from = before[field] ?? base[field]
      const to = after[field] ?? base[field]

      return [field, from + (to - from) * Math.min(1, Math.max(0, share))]
    }),
  ) as Frame
}

export function addKeyframe(scene: Scene, layerId: string, time: number): Scene {
  const t = Math.round(time)

  return {
    ...scene,
    layers: scene.layers.map((layer) =>
      layer.id === layerId
        ? {
            ...layer,
            keyframes: [
              ...(layer.keyframes ?? []).filter((keyframe) => keyframe.t !== t),
              { t, ...frameAt(layer, t) },
            ].toSorted((a, b) => a.t - b.t),
          }
        : layer,
    ),
  }
}

export function patchKeyframe(scene: Scene, layerId: string, t: number, patch: Partial<Frame>): Scene {
  return {
    ...scene,
    layers: scene.layers.map((layer) =>
      layer.id === layerId
        ? {
            ...layer,
            keyframes: (layer.keyframes ?? []).map((keyframe) =>
              keyframe.t === t ? { ...keyframe, ...patch } : keyframe,
            ),
          }
        : layer,
    ),
  }
}

export function removeKeyframe(scene: Scene, layerId: string, t: number): Scene {
  return {
    ...scene,
    layers: scene.layers.map((layer) =>
      layer.id === layerId
        ? { ...layer, keyframes: (layer.keyframes ?? []).filter((keyframe) => keyframe.t !== t) }
        : layer,
    ),
  }
}

export function clockOf(milliseconds: number): string {
  const seconds = Math.max(0, milliseconds) / 1000

  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}`
}
