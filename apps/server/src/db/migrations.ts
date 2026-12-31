import { type Kysely, sql } from 'kysely'
import type { Migration } from 'kysely/migration'

const oneTarget = 'check (num_nonnulls(artefact_id, page_id, collection_id) = 1)'
const targets = `artefact_id uuid references artefacts (id) on delete cascade,
  page_id uuid references pages (id) on delete cascade,
  collection_id uuid references collections (id) on delete cascade`
const pageOrArtefact = `artefact_id uuid references artefacts (id) on delete cascade,
  page_id uuid references pages (id) on delete cascade,
  check (num_nonnulls(artefact_id, page_id) = 1)`
const author = `author_kind text not null check (author_kind in ('person', 'agent')), author_name text not null`
const reader = `group_id uuid references groups (id) on delete cascade,
  chat_id uuid references chats (id) on delete cascade,
  check (num_nonnulls(group_id, chat_id) = 1)`
const digest = (name: string) => `${name} text not null check (${name} ~ '^[0-9a-f]{64}$')`
const ruleValues = `'all', 'days_30', 'days_7', 'days_3', 'newest_50', 'newest_20'`

const initial = `
create type access_level as enum ('none', 'view', 'suggest', 'edit');

create table users (
  id uuid primary key default gen_random_uuid(),
  issuer text not null,
  subject text not null,
  name text not null,
  appearance text not null default 'system' check (appearance in ('system', 'light', 'dark')),
  design_system_id uuid,
  keeps_instructions boolean not null default false,
  created_at timestamptz not null default now(),
  unique (issuer, subject)
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  icon text,
  colour text,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index groups_name on groups (owner_id, lower(name));

create table connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  acts_as text not null check (acts_as in ('agent', 'person')),
  group_id uuid references groups (id) on delete cascade,
  token_hash text not null unique,
  network text,
  public_key jsonb,
  waits_for_sign_in boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  check (acts_as = 'person' or num_nonnulls(group_id, public_key) = 1),
  check (num_nonnulls(network, public_key) <> 1)
);

create table connection_groups (
  connection_id uuid not null references connections (id) on delete cascade,
  external_id text not null,
  external_name text not null,
  group_id uuid references groups (id) on delete set null,
  primary key (connection_id, external_id)
);

create table authorization_codes (
  code_hash text primary key,
  owner_id uuid not null references users (id) on delete cascade,
  group_id uuid references groups (id) on delete cascade,
  client_id text not null,
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null
);

create table chats (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  network text not null,
  external_id text not null,
  name text not null,
  unique (owner_id, network, external_id)
);

create table used_calls (
  key_id text not null,
  call_id text not null,
  expires_at timestamptz not null,
  primary key (key_id, call_id)
);
create index used_calls_expiry on used_calls (expires_at);

create table collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  description text not null default '',
  icon text,
  colour text,
  position integer not null default 0,
  builtin text check (builtin in ('instructions', 'swarm')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index collections_owner on collections (owner_id, position);
create unique index collections_builtin on collections (owner_id, builtin) where builtin is not null;

create table pages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  collection_id uuid not null references collections (id) on delete cascade,
  parent_id uuid references pages (id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  body text not null default '',
  document bytea,
  position integer not null default 0,
  version integer not null default 1,
  own_access boolean not null default false,
  layer text,
  edited_by_kind text not null check (edited_by_kind in ('person', 'agent')),
  edited_by_name text not null,
  edited_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', left(body, 250000)), 'B')
  ) stored
);
create index pages_tree on pages (collection_id, parent_id, position);
create index pages_parent on pages (parent_id);
create index pages_search on pages using gin (search);
create unique index pages_layer on pages (owner_id, layer) where layer is not null;

create table page_versions (
  page_id uuid not null references pages (id) on delete cascade,
  version integer not null,
  title text not null,
  body text not null,
  ${author},
  sealed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (page_id, version)
);

create table artefacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  collection_id uuid references collections (id) on delete cascade,
  kind text not null check (kind in ('design', 'page', 'markdown', 'drawing', 'typst', 'doc', 'slides',
    'dashboard', 'motion', 'design_system', 'file')),
  title text not null check (length(title) between 1 and 300),
  latest_version integer not null default 1,
  own_access boolean not null default true,
  design_system_id uuid references artefacts (id) on delete set null,
  connection_id uuid references connections (id) on delete set null,
  chat_id text,
  ${author},
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (own_access or collection_id is not null)
);
create index artefacts_owner on artefacts (owner_id, updated_at desc);
create index artefacts_collection on artefacts (collection_id);
create index artefacts_chat on artefacts (connection_id, chat_id);
alter table users add foreign key (design_system_id) references artefacts (id) on delete set null;

create table artefact_versions (
  artefact_id uuid not null references artefacts (id) on delete cascade,
  version integer not null,
  media_type text not null,
  ${digest('sha256')},
  size bigint not null,
  note text,
  thumbnail_sha256 text,
  ${author},
  created_at timestamptz not null default now(),
  primary key (artefact_id, version)
);

create table artefact_artboards (
  artefact_id uuid not null references artefacts (id) on delete cascade,
  ${digest('sha256')},
  primary key (artefact_id, sha256)
);

create table artboard_renders (
  artefact_id uuid not null references artefacts (id) on delete cascade,
  version integer not null,
  artboard text not null,
  ${digest('sha256')},
  primary key (artefact_id, version, artboard)
);

create table artefact_texts (
  artefact_id uuid primary key references artefacts (id) on delete cascade,
  version integer not null,
  body text not null,
  search tsvector generated always as (setweight(to_tsvector('english', left(body, 250000)), 'B')) stored
);
create index artefact_texts_search on artefact_texts using gin (search);

create table artefact_data (
  artefact_id uuid not null references artefacts (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (artefact_id, key)
);

create table addresses (
  name text primary key check (name ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' and length(name) <= 63),
  ${targets},
  public boolean not null default false,
  created_at timestamptz not null default now(),
  ${oneTarget}
);
create unique index addresses_target on addresses (artefact_id, page_id, collection_id) nulls not distinct;

create table grants (
  id uuid primary key default gen_random_uuid(),
  ${targets},
  ${reader},
  level access_level not null,
  ${oneTarget},
  unique nulls not distinct (artefact_id, page_id, collection_id, group_id, chat_id)
);
create index grants_reader on grants (coalesce(group_id, chat_id));

create table access_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  ${targets},
  ${reader},
  level access_level not null check (level <> 'none'),
  reason text not null check (length(reason) between 1 and 4000),
  requested_by text not null,
  connection_id uuid references connections (id) on delete set null,
  state text not null default 'requested' check (state in ('requested', 'accepted', 'declined')),
  granted_level access_level,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  ${oneTarget}
);
create unique index access_requests_open
  on access_requests (artefact_id, page_id, collection_id, group_id, chat_id)
  nulls not distinct where state = 'requested';

create table suggestions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users (id) on delete cascade,
  ${pageOrArtefact},
  group_id uuid references groups (id) on delete set null,
  base_version integer not null,
  title text,
  body text,
  sha256 text,
  reason text not null default '',
  ${author},
  state text not null default 'requested' check (state in ('requested', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((page_id is not null) = (body is not null) and (artefact_id is not null) = (sha256 is not null))
);
create index suggestions_page on suggestions (page_id, state);
create index suggestions_artefact on suggestions (artefact_id, state);

create table comments (
  id uuid primary key default uuidv7(),
  ${pageOrArtefact},
  parent_id uuid references comments (id) on delete cascade,
  body text not null check (length(body) between 1 and 10000),
  anchor jsonb,
  resolved boolean not null default false,
  ${author},
  created_at timestamptz not null default now()
);
create index comments_page on comments (page_id, created_at);
create index comments_artefact on comments (artefact_id, created_at);

create table stars (
  user_id uuid not null references users (id) on delete cascade,
  ${targets},
  created_at timestamptz not null default now(),
  ${oneTarget},
  unique nulls not distinct (user_id, artefact_id, page_id, collection_id)
);

create table imported_items (
  owner_id uuid not null references users (id) on delete cascade,
  kind text not null,
  source_id text not null,
  local_id text not null,
  source_hash text not null,
  local_hash text not null,
  imported_at timestamptz not null default now(),
  primary key (owner_id, kind, source_id)
);

create function page_access_root(page uuid) returns uuid language sql stable as $$
  with recursive line as (
    select id, parent_id, own_access, 0 as depth from pages where id = page
    union all
    select above.id, above.parent_id, above.own_access, line.depth + 1
    from pages above join line on above.id = line.parent_id
    where not line.own_access
  )
  select id from line where own_access order by depth limit 1
$$;

create function page_level(page uuid, reader uuid) returns access_level language sql stable as $$
  select coalesce((
    select held.level
    from pages p
    cross join lateral (select page_access_root(p.id) as id) root
    join grants held on coalesce(held.group_id, held.chat_id) = reader
      and case when root.id is null then held.collection_id = p.collection_id else held.page_id = root.id end
    where p.id = page
  ), 'none')
$$;

create function artefact_level(artefact uuid, reader uuid) returns access_level language sql stable as $$
  select coalesce((
    select held.level
    from artefacts a
    join grants held on coalesce(held.group_id, held.chat_id) = reader
      and case when a.own_access then held.artefact_id = a.id else held.collection_id = a.collection_id end
    where a.id = artefact
  ), 'none')
$$;

create function collection_level(collection uuid, reader uuid) returns access_level language sql stable as $$
  select coalesce((
    select level from grants where collection_id = collection and coalesce(group_id, chat_id) = reader
  ), 'none')
$$;
`

const mycelium = `
alter table connections
  add column client_id text,
  add column part_of uuid references connections (id) on delete cascade;
create unique index connections_client on connections (owner_id, client_id, network) where part_of is null;

alter table authorization_codes
  add column network text,
  add column public_key text;

alter table suggestions
  add column connection_id uuid references connections (id) on delete set null,
  add column chat_id text;
create index suggestions_connection on suggestions (connection_id, decided_at);
`

const quickPageLevel = `
create or replace function page_level(page uuid, reader uuid) returns access_level language sql stable as $$
  with target as materialized (
    select p.collection_id, page_access_root(p.id) as root from pages p where p.id = page
  )
  select coalesce((
    select held.level
    from target
    join grants held on coalesce(held.group_id, held.chat_id) = reader
      and case when target.root is null then held.collection_id = target.collection_id else held.page_id = target.root end
  ), 'none')
$$;
`

const versionsToKeep = `
alter table users
  add column versions_to_keep text not null default 'all' check (versions_to_keep in (${ruleValues}));

alter table artefacts
  add column versions_to_keep text check (versions_to_keep in (${ruleValues}));

alter table pages
  add column versions_to_keep text check (versions_to_keep in (${ruleValues}));

create table unused_files (
  sha256 text primary key,
  since timestamptz not null
);
`

export const migrations: Record<string, Migration> = {
  '0001_initial': {
    async up(db: Kysely<unknown>) {
      await sql.raw(initial).execute(db)
    },
  },
  '0002_mycelium': {
    async up(db: Kysely<unknown>) {
      await sql.raw(mycelium).execute(db)
    },
  },
  '0003_quick_page_level': {
    async up(db: Kysely<unknown>) {
      await sql.raw(quickPageLevel).execute(db)
    },
  },
  '0004_versions_to_keep': {
    async up(db: Kysely<unknown>) {
      await sql.raw(versionsToKeep).execute(db)
    },
  },
}
