import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core'

import { AccessController } from './access/access.controller.js'
import { AccessRepository } from './access/access.repository.js'
import { AccessService } from './access/access.service.js'
import { AddressesController } from './addresses/addresses.controller.js'
import { AddressesRepository } from './addresses/addresses.repository.js'
import { AddressesService } from './addresses/addresses.service.js'
import { ArtefactsController } from './artefacts/artefacts.controller.js'
import { ArtefactsRepository } from './artefacts/artefacts.repository.js'
import { ArtefactsService } from './artefacts/artefacts.service.js'
import { FilesRepository } from './artefacts/files.repository.js'
import { AuthController } from './auth/auth.controller.js'
import { AuthGuard } from './auth/auth.guard.js'
import { AuthService } from './auth/auth.service.js'
import { PeopleRepository } from './auth/people.repository.js'
import { BootService, MIGRATIONS } from './boot/boot.service.js'
import { HealthController } from './boot/health.controller.js'
import { CollectionsController } from './collections/collections.controller.js'
import { CollectionsRepository } from './collections/collections.repository.js'
import { CollectionsService } from './collections/collections.service.js'
import { CommentsController } from './comments/comments.controller.js'
import { CommentsRepository } from './comments/comments.repository.js'
import { CommentsService } from './comments/comments.service.js'
import { CLOCK, systemClock } from './common/clock.js'
import { PAUSE, realPause } from './common/pause.js'
import { ProblemFilter } from './common/problem.filter.js'
import { createValidationPipe } from './common/validation.js'
import { CONFIG, type Config, loadConfig } from './config/config.js'
import { ConnectionsController } from './connections/connections.controller.js'
import { ConnectionsRepository } from './connections/connections.repository.js'
import { ConnectionsService } from './connections/connections.service.js'
import { createDb, DB } from './db/database.js'
import { migrations } from './db/migrations.js'
import { EventsService } from './events/events.service.js'
import { GroupsController } from './groups/groups.controller.js'
import { GroupsRepository } from './groups/groups.repository.js'
import { GroupsService } from './groups/groups.service.js'
import { ImportsController } from './imports/imports.controller.js'
import { ImportsRepository } from './imports/imports.repository.js'
import { ImportsService } from './imports/imports.service.js'
import { MyceliumGroups } from './imports/mycelium-groups.service.js'
import { MyceliumRepository } from './imports/mycelium.repository.js'
import { InstructionsRepository } from './instructions/instructions.repository.js'
import { InstructionsService } from './instructions/instructions.service.js'
import { LiveGateway } from './live/live.gateway.js'
import { ArtefactTools } from './mcp/artefact-tools.js'
import { McpController } from './mcp/mcp.controller.js'
import { McpService } from './mcp/mcp.service.js'
import { PageTools } from './mcp/page-tools.js'
import { TargetNames } from './mcp/target-names.js'
import { OauthController } from './oauth/oauth.controller.js'
import { OauthRepository } from './oauth/oauth.repository.js'
import { OauthService } from './oauth/oauth.service.js'
import { LivePages } from './pages/live-pages.js'
import { PagesController } from './pages/pages.controller.js'
import { PagesRepository } from './pages/pages.repository.js'
import { PagesService } from './pages/pages.service.js'
import { ArtefactViews } from './rendering/artefact-views.js'
import { DashboardsService } from './rendering/dashboards.service.js'
import { SnapshotsService } from './rendering/snapshots.service.js'
import { TypstController } from './rendering/typst.controller.js'
import { TypstService } from './rendering/typst.service.js'
import { RetentionController } from './retention/retention.controller.js'
import { RetentionRepository } from './retention/retention.repository.js'
import { RetentionService } from './retention/retention.service.js'
import { SearchController } from './search/search.controller.js'
import { SearchRepository } from './search/search.repository.js'
import { SearchService } from './search/search.service.js'
import { SettingsController } from './settings/settings.controller.js'
import { SettingsService } from './settings/settings.service.js'
import { SiteRoutes } from './sites/site-routes.js'
import { SitesController } from './sites/sites.controller.js'
import { SitesService } from './sites/sites.service.js'
import { StarsController } from './stars/stars.controller.js'
import { StarsRepository } from './stars/stars.repository.js'
import { StarsService } from './stars/stars.service.js'
import { SuggestionsController } from './suggestions/suggestions.controller.js'
import { SuggestionsRepository } from './suggestions/suggestions.repository.js'
import { SuggestionsService } from './suggestions/suggestions.service.js'

@Module({
  controllers: [
    HealthController,
    AuthController,
    GroupsController,
    ConnectionsController,
    AccessController,
    ArtefactsController,
    CollectionsController,
    PagesController,
    SearchController,
    StarsController,
    CommentsController,
    SuggestionsController,
    McpController,
    OauthController,
    AddressesController,
    SitesController,
    TypstController,
    SettingsController,
    ImportsController,
    RetentionController,
  ],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig(process.env) },
    { provide: CLOCK, useValue: systemClock },
    { provide: PAUSE, useValue: realPause },
    { provide: DB, useFactory: (config: Config) => createDb(config.databaseUrl), inject: [CONFIG] },
    { provide: MIGRATIONS, useValue: migrations },
    { provide: APP_FILTER, useClass: ProblemFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_GUARD, useClass: AuthGuard },
    BootService,
    EventsService,
    PeopleRepository,
    AuthService,
    GroupsRepository,
    GroupsService,
    ConnectionsRepository,
    ConnectionsService,
    AccessRepository,
    AccessService,
    FilesRepository,
    ArtefactsRepository,
    ArtefactsService,
    SettingsService,
    CommentsRepository,
    CommentsService,
    SuggestionsRepository,
    SuggestionsService,
    CollectionsRepository,
    CollectionsService,
    PagesRepository,
    PagesService,
    LivePages,
    InstructionsRepository,
    InstructionsService,
    LiveGateway,
    SearchRepository,
    SearchService,
    StarsRepository,
    StarsService,
    AddressesRepository,
    AddressesService,
    TypstService,
    DashboardsService,
    SnapshotsService,
    ArtefactViews,
    SitesService,
    SiteRoutes,
    TargetNames,
    ArtefactTools,
    PageTools,
    McpService,
    OauthRepository,
    OauthService,
    MyceliumRepository,
    MyceliumGroups,
    ImportsRepository,
    ImportsService,
    RetentionRepository,
    RetentionService,
  ],
})
export class AppModule {}
