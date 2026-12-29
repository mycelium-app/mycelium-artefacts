import type { Series } from '@artefacts/server/rendering/dashboards.service'

export type Panel = {
  id: number
  type: string
  title?: string
  gridPos?: { w?: number }
  panels?: Panel[]
}
export type Dashboard = { panels: Panel[] }
export type PanelKind = 'stat' | 'timeseries' | 'table' | 'other'
export type Shown = { series?: Series[]; error?: string }

export type Range = '1h' | '24h' | '7d' | '30d'
export const RANGES: { value: Range; label: string }[] = [
  { value: '1h', label: 'Last hour' },
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
]

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })

export function panelsOf(panels: Panel[]): Panel[] {
  return panels.flatMap((panel) => (panel.type === 'row' ? panelsOf(panel.panels ?? []) : [panel]))
}

export function kindOf({ type }: Panel): PanelKind {
  return type === 'stat' || type === 'timeseries' || type === 'table' ? type : 'other'
}

export function valueOf(value: number | undefined): string {
  if (value === undefined) {
    return 'No data'
  }

  return value.toLocaleString('en-GB', { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 2 })
}

export function momentOf(at: number, range: Range): string {
  const date = new Date(at)

  return range === '7d' || range === '30d' ? `${day.format(date)}, ${time.format(date)}` : time.format(date)
}

export function boundsOf(series: Series[]) {
  const points = series.flatMap((each) => each.points)
  const times = points.map(([at]) => at)
  const values = points.map(([, value]) => value)

  return points.length > 0
    ? {
        first: times.reduce((least, each) => Math.min(least, each)),
        last: times.reduce((most, each) => Math.max(most, each)),
        low: values.reduce((least, each) => Math.min(least, each)),
        high: values.reduce((most, each) => Math.max(most, each)),
      }
    : undefined
}

export function pathOf({ points }: Series, bounds: NonNullable<ReturnType<typeof boundsOf>>): string {
  const { first, last, low, high } = bounds

  return points
    .map(([at, value], index) => {
      const x = last === first ? 0 : ((at - first) / (last - first)) * 300
      const y = high === low ? 50 : 100 - ((value - low) / (high - low)) * 100

      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join('')
}
