import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { RealtimeEventsModule } from './realtime-events.module.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { SocketRegistry } from './socket-registry.js';

/**
 * `/ws`: the gateway (`RealtimeGateway`, per-replica `SocketRegistry`, heartbeat, expiry, Valkey
 * channel subscription) plus `RealtimeEventsModule` (domain events → socket events). The
 * handshake check is `RealtimeWsAdapter` (installed by `configureApp`) with the auth module's
 * `WsHandshakeAuthenticator`. Other processes reach the sockets through `RealtimePublisher`.
 */
@Module({
	imports: [UsersModule, RealtimeEventsModule],
	providers: [RealtimeGateway, SocketRegistry]
})
export class RealtimeModule {}
