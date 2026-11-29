/**
 * Fan-out of socket events to every API replica. The publisher puts a `RealtimeEnvelope` on the
 * Valkey channel `REALTIME_CHANNEL`; the realtime module's gateway on each replica subscribes and
 * delivers to its local sockets. Only the notifications/realtime modules call this.
 */
import type { ServerEvent } from '@karketplace/contracts';

export const REALTIME_CHANNEL = 'ws:events';

/** Who receives an event: given users, or every connected administrator. */
export type RealtimeAudience = { userIds: readonly string[] } | { admins: true };

export type RealtimeEnvelope =
	| { type: 'event'; audience: RealtimeAudience; event: ServerEvent }
	/** Close the sockets of one session (after sending `session.revoked`). */
	| { type: 'revoke'; jti: string }
	/** Close every socket of one user (password reset: all earlier tokens are void). */
	| { type: 'closeUser'; userId: string };

export abstract class RealtimePublisher {
	abstract publish(audience: RealtimeAudience, event: ServerEvent): Promise<void>;
	abstract revokeSession(jti: string): Promise<void>;
	abstract closeUserSockets(userId: string): Promise<void>;
}
