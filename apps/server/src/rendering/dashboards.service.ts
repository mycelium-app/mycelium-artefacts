import { Inject, Injectable } from '@nestjs/common'
import { z } from 'zod'

import { ArtefactsService } from '../artefacts/artefacts.service.js'
import type { Actor } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { badRequest, notFound, Problem, unavailable } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { DASHBOARD_POINTS, DASHBOARD_QUERY_TIMEOUT_MS } from '../constants.js'

const SECONDS = { '1h': 3600, '24h': 86_400, '7d': 7 * 86_400, '30d': 30 * 86_400 }

export const panelQuery = z.object({ range: z.enum(['1h', '24h', '7d', '30d']).default('24h') })

export type PanelQuery = z.infer<typeof panelQuery>
export type Series = { name: string; points: [number, number][] }

type Panel = {
  id?: number | undefined
  datasource?: unknown
  targets?: { expr?: string | undefined; legendFormat?: string | undefined }[] | undefined
  panels?: Panel[] | undefined
}

const panel: z.ZodType<Panel> = z.lazy(() =>
  z.looseObject({
    id: z.number().optional().catch(undefined),
    datasource: z.unknown().optional(),
    targets: z
      .array(z.looseObject({ expr: z.string().optional(), legendFormat: z.string().optional() }))
      .optional()
      .catch(undefined),
    panels: z.array(panel).optional().catch(undefined),
  }),
)
const dashboard = z.looseObject({ panels: z.array(panel).catch([]) })
const answer = z.object({
  status: z.string(),
  error: z.string().optional(),
  data: z
    .object({
      result: z.array(
        z.object({
          metric: z.record(z.string(), z.string()).default({}),
          values: z.array(z.tuple([z.number(), z.string()])).default([]),
        }),
      ),
    })
    .optional(),
})

function findPanel(panels: Panel[], id: number): Panel | undefined {
  for (const each of panels) {
    const found = each.id === id ? each : findPanel(each.panels ?? [], id)

    if (found) {
      return found
    }
  }

  return undefined
}

function nameOf(labels: Record<string, string>): string {
  return Object.entries(labels)
    .filter(([label]) => label !== '__name__')
    .map(([label, value]) => `${label}=${value}`)
    .join(', ')
}

@Injectable()
export class DashboardsService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
  ) {}

  async panel(
    actor: Actor,
    id: string,
    version: number,
    panelId: number,
    { range }: PanelQuery,
  ): Promise<Series[]> {
    const { kind } = await this.artefacts.get(actor, id)

    if (kind !== 'dashboard') {
      throw badRequest('not_a_dashboard', 'This is not a dashboard.')
    }

    const { body } = await this.artefacts.content(actor, id, version)
    const wanted = findPanel(dashboard.parse(JSON.parse(body.toString('utf8'))).panels, panelId)

    if (!wanted) {
      throw notFound('That panel')
    }

    if (!this.config.prometheusUrl) {
      throw unavailable('datasource_unavailable', 'No data source is set up. Set PROMETHEUS_URL.')
    }

    const source = z.object({ type: z.literal('prometheus') }).safeParse(wanted.datasource)

    if (!source.success) {
      throw badRequest(
        'datasource_unsupported',
        'This panel reads a data source other than Prometheus. Change the panel to use Prometheus.',
      )
    }

    const targets = (wanted.targets ?? []).filter((target) => target.expr?.trim())
    const series = await Promise.all(
      targets.map((target) => this.query(target.expr ?? '', target.legendFormat, SECONDS[range])),
    )

    return series.flat()
  }

  private async query(expression: string, legend: string | undefined, seconds: number): Promise<Series[]> {
    const end = Math.floor(this.clock.now().getTime() / 1000)
    const parameters = new URLSearchParams({
      query: expression,
      start: String(end - seconds),
      end: String(end),
      step: String(Math.max(15, Math.floor(seconds / DASHBOARD_POINTS))),
    })
    const base = this.config.prometheusUrl?.replace(/\/+$/, '')
    const body: unknown = await fetch(`${base}/api/v1/query_range?${parameters}`, {
      signal: AbortSignal.timeout(DASHBOARD_QUERY_TIMEOUT_MS),
    }).then(
      (response) => response.json().catch(() => undefined),
      () => {
        throw new Problem(
          502,
          'datasource_unreachable',
          'The data source did not answer. Check that Prometheus is running, then refresh.',
        )
      },
    )
    const parsed = answer.safeParse(body)

    if (!parsed.success) {
      throw new Problem(
        502,
        'datasource_invalid',
        'The data source answered with something that is not Prometheus JSON.',
      )
    }

    if (parsed.data.status !== 'success') {
      throw badRequest(
        'query_failed',
        `The data source rejected the query: ${parsed.data.error ?? 'no reason given'}`,
      )
    }

    return (parsed.data.data?.result ?? []).map(({ metric, values }) => ({
      name: legend && !legend.includes('{{') ? legend : nameOf(metric),
      points: values.map(([at, value]) => [at * 1000, Number(value)]),
    }))
  }
}
