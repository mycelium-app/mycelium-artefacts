import { api, ApiError, messageOf } from '../lib/api'
import { DEVICE_DATA_KEY } from '../lib/constants'
import type { DataEntry } from '../lib/wire'

type DataAsk = {
  mycelium: 'data'
  id: number
  op: 'list' | 'set'
  store?: 'device'
  key: string
  value: unknown
}
type LocationAsk = {
  mycelium: 'location'
  id: number
  op: 'once' | 'watch' | 'clear'
  options?: PositionOptions
}
type Ask =
  DataAsk | LocationAsk | { mycelium: 'orientation' } | { mycelium: 'vibrate'; pattern: VibratePattern }

const ORIENTATIONS = ['deviceorientation', 'deviceorientationabsolute'] as const

function readDevice(id: string): DataEntry[] {
  return JSON.parse(localStorage.getItem(`${DEVICE_DATA_KEY}${id}`) ?? '[]') as DataEntry[]
}

function writeDevice(id: string, key: string, value: unknown): DataEntry {
  const entry = { key, value, updatedAt: new Date().toISOString() }
  const others = readDevice(id).filter((each) => each.key !== key)
  localStorage.setItem(`${DEVICE_DATA_KEY}${id}`, JSON.stringify([...others, entry]))

  return entry
}

async function answerData(root: string, id: string, { op, store, key, value }: DataAsk): Promise<unknown> {
  if (store === 'device') {
    return op === 'list' ? readDevice(id) : writeDevice(id, key, value)
  }

  const path = `${root}/${id}/data`

  return op === 'list' ? api.get(path) : api.put(`${path}/${encodeURIComponent(key)}`, { value })
}

export function answerPage(frame: HTMLIFrameElement, root: string, artefactId: string): () => void {
  const ending = new AbortController()
  const watches = new Map<number, number>()
  const reply = (message: object) => frame.contentWindow?.postMessage(message, '*')

  const locate = ({ op, id, options }: LocationAsk) => {
    const found = ({ coords, timestamp }: GeolocationPosition) =>
      reply({ mycelium: 'location-reply', id, position: { coords: coords.toJSON() as object, timestamp } })
    const failed = ({ code, message }: GeolocationPositionError) =>
      reply({ mycelium: 'location-reply', id, error: { code, message } })

    if (op === 'once') {
      navigator.geolocation.getCurrentPosition(found, failed, options)
    } else if (op === 'watch') {
      watches.set(id, navigator.geolocation.watchPosition(found, failed, options))
    } else {
      navigator.geolocation.clearWatch(watches.get(id) ?? 0)
      watches.delete(id)
    }
  }

  const followOrientation = () => {
    for (const type of ORIENTATIONS) {
      const follow = (event: Event) => {
        const { alpha, beta, gamma, absolute } = event as DeviceOrientationEvent
        reply({ mycelium: 'orientation-reply', type, reading: { alpha, beta, gamma, absolute } })
      }
      window.addEventListener(type, follow, { signal: ending.signal })
    }
  }

  const listen = async ({ source, data }: MessageEvent<Ask | undefined>) => {
    if (source !== frame.contentWindow || !data) {
      return
    }

    if (data.mycelium === 'location') {
      locate(data)
    } else if (data.mycelium === 'orientation') {
      followOrientation()
    } else if (data.mycelium === 'vibrate') {
      navigator.vibrate(data.pattern)
    } else if (data.mycelium === 'data') {
      try {
        const body = await answerData(root, artefactId, data)
        reply({ mycelium: 'data-reply', id: data.id, status: 200, body })
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 500
        reply({ mycelium: 'data-reply', id: data.id, status, body: { message: messageOf(error) } })
      }
    }
  }

  window.addEventListener('message', (event: MessageEvent) => void listen(event), { signal: ending.signal })

  return () => {
    ending.abort()
    watches.forEach((watch) => navigator.geolocation.clearWatch(watch))
  }
}
