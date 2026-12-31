import { Inject, Injectable } from '@nestjs/common'
import { type RawBuilder, sql } from 'kysely'

import { artboardHashes, parseDesign } from '../artefacts/designs.js'
import { DB, type Db } from '../db/database.js'
import type { ArtefactKind } from '../db/schema.js'
import { type RuleCount, type VersionRule, versionAmounts } from './retention.schemas.js'

export type VersionKind = 'artefact' | 'page'
export type ItemWithOlder = { kind: VersionKind; id: string; ownerId: string }

type Columns = { items: string; versions: string; column: string; current: string; date: string }
type DeletedVersion = { version: number; sha256: string | null; thumbnail: string | null }
type HeldRow = { kind: ArtefactKind | null; rule: VersionRule }

const COLUMNS: Record<VersionKind, Columns> = {
  artefact: {
    items: 'artefacts',
    versions: 'artefact_versions',
    column: 'artefact_id',
    current: 'latest_version',
    date: 'created_at',
  },
  page: {
    items: 'pages',
    versions: 'page_versions',
    column: 'page_id',
    current: 'version',
    date: 'updated_at',
  },
}

const named = (value: string) => sql.raw(value)

const cuts = sql.join(
  Object.entries(versionAmounts).flatMap(([rule, amount]) =>
    amount === null ? [] : [sql`(${rule}::text, ${amount.kind}::text, ${amount.amount}::int)`],
  ),
  sql`, `,
)

function doomed(
  kind: VersionKind,
  where: RawBuilder<unknown>,
  rule: VersionRule | null,
  now: Date,
): RawBuilder<{ itemId: string; version: number }> {
  const { items, versions, column, current, date } = COLUMNS[kind]
  const chosen =
    rule === null ? sql`coalesce(s.versions_to_keep, owner.versions_to_keep)` : sql`${rule}::text`

  return sql`
    with subject as (
      select s.id, s.${named(current)} as current, ${chosen} as rule
      from ${named(items)} s
      join users owner on owner.id = s.owner_id
      where ${where}
    ),
    held as (
      select comment.${named(column)} as subject, coalesce(
        (select max(version.version) from ${named(versions)} version
          where version.${named(column)} = comment.${named(column)}
            and version.created_at <= comment.created_at),
        (select min(version.version) from ${named(versions)} version
          where version.${named(column)} = comment.${named(column)})
      ) as version
      from comments comment
      where comment.${named(column)} is not null
    ),
    asked as (
      select suggestion.${named(column)} as subject, suggestion.base_version as version
      from suggestions suggestion
      where suggestion.state = 'requested' and suggestion.${named(column)} is not null
    ),
    ranked as (
      select subject.id as subject, version.version, version.${named(date)} as dated,
        row_number() over (partition by subject.id order by version.version desc) as newest
      from subject
      join ${named(versions)} version on version.${named(column)} = subject.id
    )
    select ranked.subject as "itemId", ranked.version as "version"
    from ranked
    join subject on subject.id = ranked.subject
    join (values ${cuts}) as cut (rule, kind, amount) on cut.rule = subject.rule
    where ranked.version <> subject.current
      and not exists (
        select 1 from held where held.subject = ranked.subject and held.version = ranked.version
      )
      and not exists (
        select 1 from asked where asked.subject = ranked.subject and asked.version = ranked.version
      )
      and ((cut.kind = 'days' and ranked.dated < ${now}::timestamptz - cut.amount * interval '1 day')
        or (cut.kind = 'newest' and ranked.newest > cut.amount))
    order by ranked.version
  `
}

@Injectable()
export class RetentionRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async countGeneral(ownerId: string, rule: VersionRule | null, now: Date): Promise<RuleCount> {
    const [artefacts, pages] = await Promise.all([
      this.countIn('artefact', sql`s.owner_id = ${ownerId} and s.versions_to_keep is null`, rule, now),
      this.countIn('page', sql`s.owner_id = ${ownerId} and s.versions_to_keep is null`, rule, now),
    ])

    return { versions: artefacts.versions + pages.versions, items: artefacts.items + pages.items }
  }

  countItem(kind: VersionKind, id: string, rule: VersionRule | null, now: Date): Promise<RuleCount> {
    return this.countIn(kind, sql`s.id = ${id}`, rule, now)
  }

  async listWithOlder(now: Date): Promise<ItemWithOlder[]> {
    const [artefacts, pages] = await Promise.all([
      this.olderItems('artefact', now),
      this.olderItems('page', now),
    ])

    return [...artefacts, ...pages]
  }

  ownRule(kind: VersionKind, id: string): Promise<VersionRule | null | undefined> {
    return sql<{ rule: VersionRule | null }>`
      select s.versions_to_keep as "rule" from ${named(COLUMNS[kind].items)} s where s.id = ${id}
    `
      .execute(this.db)
      .then(({ rows }) => rows[0]?.rule)
  }

  async setOwn(kind: VersionKind, id: string, rule: VersionRule | null): Promise<void> {
    await sql`
      update ${named(COLUMNS[kind].items)} set versions_to_keep = ${rule} where id = ${id}
    `.execute(this.db)
  }

  async deleteOlder(
    kind: VersionKind,
    id: string,
    now: Date,
    limit: number,
    read: (sha256: string) => Promise<Buffer>,
  ): Promise<number> {
    return this.db.transaction().execute(async (transaction) => {
      const held = await this.heldRule(transaction, kind, id)

      if (!held) {
        return 0
      }

      const deleted = await this.removeVersions(transaction, kind, id, held.rule, now, limit)

      if (deleted.length === 0) {
        return 0
      }

      if (kind === 'artefact') {
        await this.removeArtboardFiles(transaction, id, held.kind === 'design', deleted, now, read)
      }

      await transaction
        .updateTable('importedItems')
        .set({ localHash: '' })
        .where('kind', '=', kind)
        .where('localId', '=', id)
        .execute()

      return deleted.length
    })
  }

  async listUnused(olderThan: Date, limit: number): Promise<string[]> {
    const rows = await this.db
      .selectFrom('unusedFiles')
      .select('sha256')
      .where('since', '<=', olderThan)
      .orderBy('since')
      .orderBy('sha256')
      .limit(limit)
      .execute()

    return rows.map((row) => row.sha256)
  }

  async isUsed(sha256: string): Promise<boolean> {
    const { rows } = await sql<{ isUsed: boolean }>`
      select exists (select 1 from artefact_versions
          where sha256 = ${sha256} or thumbnail_sha256 = ${sha256})
        or exists (select 1 from artefact_artboards where sha256 = ${sha256})
        or exists (select 1 from artboard_renders where sha256 = ${sha256})
        or exists (select 1 from suggestions where sha256 = ${sha256}) as "isUsed"
    `.execute(this.db)

    return rows[0]?.isUsed === true
  }

  async forget(sha256: string, olderThan: Date): Promise<void> {
    await this.db
      .deleteFrom('unusedFiles')
      .where('sha256', '=', sha256)
      .where('since', '<=', olderThan)
      .execute()
  }

  private async countIn(
    kind: VersionKind,
    where: RawBuilder<unknown>,
    rule: VersionRule | null,
    now: Date,
  ): Promise<RuleCount> {
    const { rows } = await sql<RuleCount>`
      with doomed as (${doomed(kind, where, rule, now)})
      select count(*) as "versions", count(distinct doomed."itemId") as "items" from doomed
    `.execute(this.db)
    const found = rows[0]

    return { versions: Number(found?.versions ?? 0), items: Number(found?.items ?? 0) }
  }

  private async olderItems(kind: VersionKind, now: Date): Promise<ItemWithOlder[]> {
    const { rows } = await sql<{ id: string; ownerId: string }>`
      with doomed as (${doomed(kind, sql`true`, null, now)})
      select s.id as "id", s.owner_id as "ownerId"
      from ${named(COLUMNS[kind].items)} s
      where exists (select 1 from doomed where doomed."itemId" = s.id)
      order by s.id
    `.execute(this.db)

    return rows.map((row) => ({ kind, id: row.id, ownerId: row.ownerId }))
  }

  private async heldRule(transaction: Db, kind: VersionKind, id: string): Promise<HeldRow | undefined> {
    const artefactKind = kind === 'artefact' ? sql`s.kind` : sql`null::text`
    const { rows } = await sql<HeldRow>`
      select ${artefactKind} as "kind", coalesce(s.versions_to_keep, owner.versions_to_keep) as "rule"
      from ${named(COLUMNS[kind].items)} s
      join users owner on owner.id = s.owner_id
      where s.id = ${id}
      for update of s
    `.execute(transaction)

    return rows[0]
  }

  private async removeVersions(
    transaction: Db,
    kind: VersionKind,
    id: string,
    rule: VersionRule,
    now: Date,
    limit: number,
  ): Promise<DeletedVersion[]> {
    const { versions, column } = COLUMNS[kind]
    const returning =
      kind === 'artefact'
        ? sql`v.version as "version", v.sha256 as "sha256", v.thumbnail_sha256 as "thumbnail"`
        : sql`v.version as "version", null::text as "sha256", null::text as "thumbnail"`
    const { rows } = await sql<DeletedVersion>`
      with doomed as (${doomed(kind, sql`s.id = ${id}`, rule, now)} limit ${limit})
      delete from ${named(versions)} v using doomed d
      where v.${named(column)} = d."itemId" and v.version = d."version"
      returning ${returning}
    `.execute(transaction)

    return rows
  }

  private async removeArtboardFiles(
    transaction: Db,
    id: string,
    isDesign: boolean,
    deleted: DeletedVersion[],
    now: Date,
    read: (sha256: string) => Promise<Buffer>,
  ): Promise<void> {
    const unused = new Set<string>()

    for (const row of deleted) {
      for (const sha256 of [row.sha256, row.thumbnail]) {
        if (sha256) {
          unused.add(sha256)
        }
      }
    }

    const renders = await transaction
      .deleteFrom('artboardRenders')
      .where('artefactId', '=', id)
      .where(
        'version',
        'not in',
        transaction.selectFrom('artefactVersions').select('version').where('artefactId', '=', id),
      )
      .returning('sha256')
      .execute()

    for (const render of renders) {
      unused.add(render.sha256)
    }

    if (isDesign) {
      const kept = await this.keptArtboards(transaction, id, read)
      const dropped = await transaction
        .deleteFrom('artefactArtboards')
        .where('artefactId', '=', id)
        .$if(kept.size > 0, (query) => query.where('sha256', 'not in', [...kept]))
        .returning('sha256')
        .execute()

      for (const artboard of dropped) {
        unused.add(artboard.sha256)
      }
    }

    if (unused.size === 0) {
      return
    }

    await transaction
      .insertInto('unusedFiles')
      .values([...unused].map((sha256) => ({ sha256, since: now })))
      .onConflict((existing) => existing.column('sha256').doUpdateSet({ since: now }))
      .execute()
  }

  private async keptArtboards(
    transaction: Db,
    id: string,
    read: (sha256: string) => Promise<Buffer>,
  ): Promise<Set<string>> {
    const versions = await transaction
      .selectFrom('artefactVersions')
      .select('sha256')
      .where('artefactId', '=', id)
      .execute()
    const suggestions = await transaction
      .selectFrom('suggestions')
      .select('sha256')
      .where('artefactId', '=', id)
      .where('sha256', 'is not', null)
      .execute()
    const documents = new Set(
      [...versions, ...suggestions].flatMap((row) => (row.sha256 === null ? [] : [row.sha256])),
    )
    const kept = new Set<string>()

    for (const sha256 of documents) {
      const design = parseDesign(await read(sha256))

      for (const artboard of artboardHashes(design)) {
        kept.add(artboard)
      }
    }

    return kept
  }
}
