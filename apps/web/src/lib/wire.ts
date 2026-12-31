import type {
  Access as ServerAccess,
  AccessRequest as ServerAccessRequest,
} from '@artefacts/server/access/access.schemas'
import type { Address as ServerAddress } from '@artefacts/server/addresses/addresses.schemas'
import type {
  Artefact as ServerArtefact,
  ArtefactVersion as ServerArtefactVersion,
  DataEntry as ServerDataEntry,
  Saved as ServerSaved,
} from '@artefacts/server/artefacts/artefacts.schemas'
import type { Collection as ServerCollection } from '@artefacts/server/collections/collections.schemas'
import type { Comment as ServerComment } from '@artefacts/server/comments/comments.schemas'
import type { Connection as ServerConnection } from '@artefacts/server/connections/connections.schemas'
import type { Group as ServerGroup } from '@artefacts/server/groups/groups.repository'
import type {
  Page as ServerPage,
  PageSummary as ServerPageSummary,
  PageVersion as ServerPageVersion,
} from '@artefacts/server/pages/pages.schemas'
import type {
  RuleCount as ServerRuleCount,
  VersionRule as ServerVersionRule,
} from '@artefacts/server/retention/retention.schemas'
import type { SearchHit as ServerSearchHit } from '@artefacts/server/search/search.schemas'
import type { Settings as ServerSettings } from '@artefacts/server/settings/settings.schemas'
import type { Suggestion as ServerSuggestion } from '@artefacts/server/suggestions/suggestions.schemas'

export type Wire<Value> = Value extends Date
  ? string
  : Value extends (infer Item)[]
    ? Wire<Item>[]
    : Value extends object
      ? { [Key in keyof Value]: Wire<Value[Key]> }
      : Value

export type { Change } from '@artefacts/server/events/events.service'
export type { Decision, Level, TargetKind } from '@artefacts/server/access/access.schemas'
export type { ArtefactKind, AuthorKind } from '@artefacts/server/db/schema'

export type Access = Wire<ServerAccess>
export type AccessRequest = Wire<ServerAccessRequest>
export type Address = Wire<ServerAddress>
export type Artefact = Wire<ServerArtefact>
export type ShownArtefact = Pick<Artefact, 'id' | 'kind' | 'title' | 'mediaType' | 'size'>
export type ArtefactVersion = Wire<ServerArtefactVersion>
export type Collection = Wire<ServerCollection>
export type Comment = Wire<ServerComment>
export type Connection = Wire<ServerConnection>
export type DataEntry = Omit<Wire<ServerDataEntry>, 'value'> & { value: unknown }
export type Group = Wire<ServerGroup>
export type Page = Wire<ServerPage>
export type PageSummary = Wire<ServerPageSummary>
export type PageVersion = Wire<ServerPageVersion>
export type RuleCount = Wire<ServerRuleCount>
export type Saved = Wire<ServerSaved>
export type SearchHit = Wire<ServerSearchHit>
export type Settings = ServerSettings
export type VersionRule = ServerVersionRule
export type Suggestion = Wire<ServerSuggestion>
