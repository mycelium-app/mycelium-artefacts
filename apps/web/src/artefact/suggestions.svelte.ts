import { api } from '../lib/api'
import { Optimistic } from '../lib/optimistic.svelte'
import { Resource } from '../lib/resource.svelte'
import type { Suggestion } from '../lib/wire'

export class Suggestions {
  private readonly stored = $state.raw<Resource<Suggestion[]>>()
  private readonly changes = new Optimistic()

  readonly all = $derived(this.changes.view(this.stored?.value ?? []))
  readonly first = $derived(this.all[0])

  constructor(kind: 'artefact' | 'page', id: string) {
    const stored = new Resource<Suggestion[]>(
      () => api.get<Suggestion[]>(`/api/suggestions/${kind}/${id}`),
      (change) => change.type === 'suggestions' && change.id === id,
    )
    this.stored = stored
    void stored.load()
  }

  decide({ id }: Suggestion, decision: 'accept' | 'decline'): void {
    void this.changes.run({
      ids: [id],
      hide: true,
      send: () => api.post(`/api/suggestions/${id}/decision`, { decision }),
      keep: () => this.stored?.load(),
      failure: decision === 'accept' ? 'The change was not accepted.' : 'The change was not declined.',
    })
  }
}
