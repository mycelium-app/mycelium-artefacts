import { Injectable } from '@nestjs/common'
import { filter, map, type Observable, Subject } from 'rxjs'

export type Change =
  | { type: 'artefact' | 'page' | 'collection'; id: string; version?: number; deleted?: true }
  | { type: 'comments' | 'suggestions' | 'data'; id: string }
  | { type: 'import' | 'groups' | 'connections' | 'access' | 'requests' | 'stars' | 'settings' }

@Injectable()
export class EventsService {
  private readonly changes = new Subject<{ ownerId: string; change: Change }>()

  announce(ownerId: string, change: Change): void {
    this.changes.next({ ownerId, change })
  }

  all(): Observable<{ ownerId: string; change: Change }> {
    return this.changes.asObservable()
  }

  of(ownerId: string): Observable<Change> {
    return this.changes.pipe(
      filter((event) => event.ownerId === ownerId),
      map((event) => event.change),
    )
  }
}
