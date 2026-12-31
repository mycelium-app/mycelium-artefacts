import type { ColumnType, Generated } from 'kysely'

import type { VersionRule } from '../retention/retention.schemas.js'

export type ArtefactKind =
  | 'design'
  | 'page'
  | 'markdown'
  | 'drawing'
  | 'typst'
  | 'doc'
  | 'slides'
  | 'dashboard'
  | 'motion'
  | 'design_system'
  | 'file'

export type AccessLevel = 'none' | 'view' | 'suggest' | 'edit'
export type AuthorKind = 'person' | 'agent'
export type RequestState = 'requested' | 'accepted' | 'declined'

type Created = ColumnType<Date, Date | undefined, Date>
type Json = ColumnType<unknown, string, string>

type Target = { artefactId: string | null; pageId: string | null; collectionId: string | null }

type Reader = { groupId: string | null; chatId: string | null }

type Author = { authorKind: AuthorKind; authorName: string }

export type Database = {
  users: {
    id: Generated<string>
    issuer: string
    subject: string
    name: string
    appearance: Generated<'system' | 'light' | 'dark'>
    designSystemId: string | null
    keepsInstructions: Generated<boolean>
    versionsToKeep: Generated<VersionRule>
    createdAt: Created
  }
  sessions: { tokenHash: string; userId: string; expiresAt: Date; createdAt: Created }
  groups: {
    id: Generated<string>
    ownerId: string
    name: string
    icon: string | null
    colour: string | null
    position: Generated<number>
    createdAt: Created
  }
  connections: {
    id: Generated<string>
    ownerId: string
    name: string
    actsAs: 'agent' | 'person'
    groupId: string | null
    tokenHash: string
    network: string | null
    publicKey: Json | null
    waitsForSignIn: Generated<boolean>
    clientId: string | null
    partOf: string | null
    createdAt: Created
    lastUsedAt: Date | null
  }
  connectionGroups: { connectionId: string; externalId: string; externalName: string; groupId: string | null }
  authorizationCodes: {
    codeHash: string
    ownerId: string
    groupId: string | null
    clientId: string
    redirectUri: string
    codeChallenge: string
    network: string | null
    publicKey: string | null
    expiresAt: Date
  }
  chats: { id: Generated<string>; ownerId: string; network: string; externalId: string; name: string }
  usedCalls: { keyId: string; callId: string; expiresAt: Date }
  collections: {
    id: Generated<string>
    ownerId: string
    name: string
    description: Generated<string>
    icon: string | null
    colour: string | null
    position: Generated<number>
    builtin: 'instructions' | 'swarm' | null
    createdAt: Created
    updatedAt: Created
  }
  pages: {
    id: Generated<string>
    ownerId: string
    collectionId: string
    parentId: string | null
    title: string
    body: Generated<string>
    document: Buffer | null
    position: Generated<number>
    version: Generated<number>
    ownAccess: Generated<boolean>
    layer: string | null
    versionsToKeep: VersionRule | null
    editedByKind: AuthorKind
    editedByName: string
    editedAt: Created
    createdAt: Created
  }
  pageVersions: Author & {
    pageId: string
    version: number
    title: string
    body: string
    sealed: Generated<boolean>
    createdAt: Created
    updatedAt: Created
  }
  artefacts: Author & {
    id: Generated<string>
    ownerId: string
    collectionId: string | null
    kind: ArtefactKind
    title: string
    latestVersion: Generated<number>
    ownAccess: Generated<boolean>
    designSystemId: string | null
    connectionId: string | null
    chatId: string | null
    versionsToKeep: VersionRule | null
    createdAt: Created
    updatedAt: Created
  }
  artefactVersions: Author & {
    artefactId: string
    version: number
    mediaType: string
    sha256: string
    size: number
    note: string | null
    thumbnailSha256: string | null
    createdAt: Created
  }
  artefactArtboards: { artefactId: string; sha256: string }
  artboardRenders: { artefactId: string; version: number; artboard: string; sha256: string }
  artefactTexts: { artefactId: string; version: number; body: string }
  artefactData: { artefactId: string; key: string; value: Json; updatedAt: Created }
  addresses: Target & { name: string; public: Generated<boolean>; createdAt: Created }
  grants: Target & Reader & { id: Generated<string>; level: AccessLevel }
  accessRequests: Target &
    Reader & {
      id: Generated<string>
      ownerId: string
      level: AccessLevel
      reason: string
      requestedBy: string
      connectionId: string | null
      state: Generated<RequestState>
      grantedLevel: AccessLevel | null
      createdAt: Created
      decidedAt: Date | null
    }
  suggestions: Omit<Target, 'collectionId'> &
    Author & {
      id: Generated<string>
      ownerId: string
      groupId: string | null
      baseVersion: number
      title: string | null
      body: string | null
      sha256: string | null
      reason: string
      connectionId: string | null
      chatId: string | null
      state: Generated<RequestState>
      createdAt: Created
      decidedAt: Date | null
    }
  comments: Omit<Target, 'collectionId'> &
    Author & {
      id: Generated<string>
      parentId: string | null
      body: string
      anchor: Json | null
      resolved: Generated<boolean>
      createdAt: Created
    }
  stars: Target & { userId: string; createdAt: Created }
  unusedFiles: { sha256: string; since: Date }
  importedItems: {
    ownerId: string
    kind: string
    sourceId: string
    localId: string
    sourceHash: string
    localHash: string
    importedAt: Created
  }
}
