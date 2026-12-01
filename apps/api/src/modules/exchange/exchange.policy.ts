/**
 * Exchange rules, pure (no I/O). Two transition tables, each naming who may trigger which move;
 * every write in `ExchangeService` / `ExchangeCancellations` goes through `decideTransaction` and
 * `decideArrangement`, so no code path changes a status the table does not allow.
 *
 * Transaction (one exchange attempt of a listing between provider = owner and receiver):
 *
 *   action        by           from                 to
 *   agree         recipient    PROPOSED             AGREED      (first proposal accepted)
 *   revise        participant  PROPOSED, AGREED     (same)      (a new or changed proposal)
 *   decline       recipient    PROPOSED             CANCELED    (first proposal rejected)
 *   withdraw      proposer     PROPOSED             CANCELED    (first proposal withdrawn)
 *   cancel        participant  PROPOSED, AGREED     CANCELED
 *   confirm       participant  AGREED               AGREED      (first completion confirmation)
 *   complete      participant  AGREED               COMPLETED   (second confirmation)
 *   systemCancel  system       PROPOSED, AGREED     CANCELED    (removal, reserved elsewhere,
 *                                                               external completion, overdue)
 *
 * Arrangement (a proposed or agreed time and place):
 *
 *   action        by           from                 to
 *   accept        recipient    PROPOSED             ACCEPTED
 *   reject        recipient    PROPOSED             REJECTED
 *   withdraw      proposer     PROPOSED             CANCELED
 *   replace       participant  PROPOSED             SUPERSEDED  (a newer proposal in the same transaction)
 *   supersede     system       ACCEPTED             SUPERSEDED  (a change was accepted)
 *   cancel        system       PROPOSED, ACCEPTED   CANCELED    (its transaction was canceled,
 *                                                               completion started, or it expired)
 *
 * While a change is proposed on an AGREED transaction the ACCEPTED arrangement stays in force; it
 * is superseded only when the change is accepted. Rejecting or withdrawing a change keeps it;
 * rejecting or withdrawing a first proposal cancels the transaction. Once either participant has
 * confirmed completion, the arrangement can no longer change.
 */
import type { ArrangementStatus, TransactionStatus } from '@karketplace/contracts';

/* ---------- actors ---------- */

/**
 * Who acts, relative to the record: `recipient` / `proposer` relative to an arrangement (the
 * person who did not / did propose it), `participant` either of the two, `system` the server.
 */
export type ExchangeActorKind = 'participant' | 'recipient' | 'proposer' | 'system';

export interface ExchangeActor {
	/** `null` for the system. */
	userId: string | null;
}

export const SYSTEM: ExchangeActor = { userId: null };

/* ---------- tables ---------- */

interface Transition<S extends string> {
	readonly by: ExchangeActorKind;
	readonly from: readonly S[];
	/** `null`: the status stays as it is. */
	readonly to: S | null;
}

export type TransactionAction =
	| 'agree'
	| 'revise'
	| 'decline'
	| 'withdraw'
	| 'cancel'
	| 'confirm'
	| 'complete'
	| 'systemCancel';

export const TRANSACTION_TRANSITIONS: Readonly<
	Record<TransactionAction, Transition<TransactionStatus>>
> = {
	agree: { by: 'recipient', from: ['PROPOSED'], to: 'AGREED' },
	revise: { by: 'participant', from: ['PROPOSED', 'AGREED'], to: null },
	decline: { by: 'recipient', from: ['PROPOSED'], to: 'CANCELED' },
	withdraw: { by: 'proposer', from: ['PROPOSED'], to: 'CANCELED' },
	cancel: { by: 'participant', from: ['PROPOSED', 'AGREED'], to: 'CANCELED' },
	confirm: { by: 'participant', from: ['AGREED'], to: null },
	complete: { by: 'participant', from: ['AGREED'], to: 'COMPLETED' },
	systemCancel: { by: 'system', from: ['PROPOSED', 'AGREED'], to: 'CANCELED' }
};

export type ArrangementAction =
	| 'accept'
	| 'reject'
	| 'withdraw'
	| 'replace'
	| 'supersede'
	| 'cancel';

export const ARRANGEMENT_TRANSITIONS: Readonly<
	Record<ArrangementAction, Transition<ArrangementStatus>>
> = {
	accept: { by: 'recipient', from: ['PROPOSED'], to: 'ACCEPTED' },
	reject: { by: 'recipient', from: ['PROPOSED'], to: 'REJECTED' },
	withdraw: { by: 'proposer', from: ['PROPOSED'], to: 'CANCELED' },
	replace: { by: 'participant', from: ['PROPOSED'], to: 'SUPERSEDED' },
	supersede: { by: 'system', from: ['ACCEPTED'], to: 'SUPERSEDED' },
	cancel: { by: 'system', from: ['PROPOSED', 'ACCEPTED'], to: 'CANCELED' }
};

/* ---------- facts ---------- */

export interface TransactionFacts {
	status: TransactionStatus;
	providerId: string;
	receiverId: string;
	providerConfirmedAt: Date | null;
	receiverConfirmedAt: Date | null;
}

export interface ArrangementFacts {
	status: ArrangementStatus;
	proposedById: string;
}

export type Verdict<T = TransactionStatus | ArrangementStatus> =
	| { ok: true; to: T }
	| { ok: false; code: 'FORBIDDEN' | 'CONFLICT'; message: string };

export function isParty(tx: Pick<TransactionFacts, 'providerId' | 'receiverId'>, userId: string) {
	return tx.providerId === userId || tx.receiverId === userId;
}

export function otherParty(
	tx: Pick<TransactionFacts, 'providerId' | 'receiverId'>,
	userId: string
): string {
	return tx.providerId === userId ? tx.receiverId : tx.providerId;
}

export function isActive(status: TransactionStatus): boolean {
	return status === 'PROPOSED' || status === 'AGREED';
}

export function completionStarted(tx: TransactionFacts): boolean {
	return tx.providerConfirmedAt !== null || tx.receiverConfirmedAt !== null;
}

export function hasConfirmed(tx: TransactionFacts, userId: string): boolean {
	return tx.providerId === userId
		? tx.providerConfirmedAt !== null
		: tx.receiverConfirmedAt !== null;
}

function actorFits(
	kind: ExchangeActorKind,
	actor: ExchangeActor,
	tx: Pick<TransactionFacts, 'providerId' | 'receiverId'>,
	proposedById?: string
): boolean {
	if (kind === 'system') return actor.userId === null;
	if (actor.userId === null || !isParty(tx, actor.userId)) return false;
	switch (kind) {
		case 'participant':
			return true;
		case 'recipient':
			return proposedById !== undefined && proposedById !== actor.userId;
		case 'proposer':
			return proposedById === actor.userId;
	}
}

/**
 * The transaction table's answer. `proposedById` is the arrangement in question for
 * `agree`/`decline`/`withdraw`. A wrong actor is FORBIDDEN, a wrong status CONFLICT.
 */
export function decideTransaction(
	action: TransactionAction,
	tx: TransactionFacts,
	actor: ExchangeActor,
	proposedById?: string
): Verdict<TransactionStatus> {
	const rule = TRANSACTION_TRANSITIONS[action];
	if (!actorFits(rule.by, actor, tx, proposedById)) {
		return { ok: false, code: 'FORBIDDEN', message: EXCHANGE_MESSAGES.notAllowed };
	}
	if (!rule.from.includes(tx.status)) {
		return { ok: false, code: 'CONFLICT', message: inactiveMessage(tx.status) };
	}
	return { ok: true, to: rule.to ?? tx.status };
}

export function decideArrangement(
	action: ArrangementAction,
	arrangement: ArrangementFacts,
	tx: Pick<TransactionFacts, 'providerId' | 'receiverId'>,
	actor: ExchangeActor
): Verdict<ArrangementStatus> {
	const rule = ARRANGEMENT_TRANSITIONS[action];
	if (!actorFits(rule.by, actor, tx, arrangement.proposedById)) {
		return { ok: false, code: 'FORBIDDEN', message: ARRANGEMENT_FORBIDDEN[action] };
	}
	if (!rule.from.includes(arrangement.status)) {
		return { ok: false, code: 'CONFLICT', message: EXCHANGE_MESSAGES.alreadyAnswered };
	}
	return { ok: true, to: rule.to! };
}

/** The arrangements that `action` moves when applied to every arrangement of a transaction. */
export function statusesMovedBy(action: ArrangementAction): readonly ArrangementStatus[] {
	return ARRANGEMENT_TRANSITIONS[action].from;
}

function inactiveMessage(status: TransactionStatus): string {
	return isActive(status) ? EXCHANGE_MESSAGES.notReserved : EXCHANGE_MESSAGES.noLongerActive;
}

/* ---------- use-case checks, in the route comments' order ---------- */

export type Check = { ok: true } | { ok: false; code: 'FORBIDDEN' | 'CONFLICT'; message: string };

const OK: Check = { ok: true };

/** Shared accept / reject / withdraw checks after NOT_FOUND: arrangement PROPOSED, transaction active. */
export function pendingProposalCheck(arrangement: ArrangementFacts, tx: TransactionFacts): Check {
	if (arrangement.status !== 'PROPOSED') {
		return { ok: false, code: 'CONFLICT', message: EXCHANGE_MESSAGES.alreadyAnswered };
	}
	if (!isActive(tx.status)) {
		return { ok: false, code: 'CONFLICT', message: EXCHANGE_MESSAGES.noLongerActive };
	}
	return OK;
}

/** `proposeExchange` on an existing active transaction. */
export function reviseCheck(tx: TransactionFacts): Check {
	if (completionStarted(tx)) {
		return { ok: false, code: 'CONFLICT', message: EXCHANGE_MESSAGES.completionStarted };
	}
	return OK;
}

/** `cancelTransaction` after NOT_FOUND. */
export function cancelCheck(tx: TransactionFacts): Check {
	if (!isActive(tx.status)) {
		return {
			ok: false,
			code: 'CONFLICT',
			message: `This exchange is already ${tx.status.toLowerCase()}.`
		};
	}
	return OK;
}

/**
 * `confirmCompletion` after NOT_FOUND: `noop` when already COMPLETED or the actor already
 * confirmed (idempotent PUT), CONFLICT when not AGREED.
 */
export function confirmCheck(tx: TransactionFacts, userId: string): Check | { ok: 'noop' } {
	if (tx.status === 'COMPLETED' || hasConfirmed(tx, userId)) return { ok: 'noop' };
	if (tx.status !== 'AGREED') {
		return { ok: false, code: 'CONFLICT', message: EXCHANGE_MESSAGES.notReserved };
	}
	return OK;
}

/** The completion columns after `userId` confirms, and whether both have now confirmed. */
export function confirmationOf(
	tx: TransactionFacts,
	userId: string,
	now: Date
): { providerConfirmedAt: Date | null; receiverConfirmedAt: Date | null; both: boolean } {
	const providerConfirmedAt = tx.providerId === userId ? now : tx.providerConfirmedAt;
	const receiverConfirmedAt = tx.receiverId === userId ? now : tx.receiverConfirmedAt;
	return {
		providerConfirmedAt,
		receiverConfirmedAt,
		both: providerConfirmedAt !== null && receiverConfirmedAt !== null
	};
}

/* ---------- overdue (ground rule 7) ---------- */

/** An AGREED exchange is canceled this long after its accepted time unless both confirmed. */
export const OVERDUE_GRACE_MS = 24 * 60 * 60 * 1000;

export function agreedOverdueBefore(now: Date): Date {
	return new Date(now.getTime() - OVERDUE_GRACE_MS);
}

export function completionWindowOpen(scheduledAt: Date, now: Date): boolean {
	return scheduledAt >= agreedOverdueBefore(now);
}

/* ---------- views ---------- */

export function summaryFlags(
	tx: TransactionFacts,
	userId: string,
	reviewed: boolean
): { awaitingMyConfirmation: boolean; canReview: boolean } {
	return {
		awaitingMyConfirmation: tx.status === 'AGREED' && !hasConfirmed(tx, userId),
		canReview: tx.status === 'COMPLETED' && !reviewed
	};
}

/* ---------- messages ---------- */

export const EXCHANGE_MESSAGES = {
	conversationNotFound: 'This conversation does not exist or you are not a participant.',
	requestConversation: 'Exchanges are arranged from listing conversations.',
	listingNotAvailableForNew: 'This listing is not available for a new exchange.',
	completionStarted: 'Completion has started, so the arrangement can no longer change.',
	proposalNotFound: 'This proposal does not exist.',
	transactionNotFound: 'This exchange does not exist or you are not a participant.',
	alreadyAnswered: 'This proposal was already answered or replaced.',
	noLongerActive: 'This exchange is no longer active.',
	listingNotAvailableForAccept:
		'This listing is no longer available, so the proposal cannot be accepted.',
	anotherReserved: 'Another exchange already reserved this listing.',
	notReserved: 'Only a reserved exchange with an accepted arrangement can be completed.',
	notAllowed: 'You are not a participant in this exchange.'
} as const;

const ARRANGEMENT_FORBIDDEN: Readonly<Record<ArrangementAction, string>> = {
	accept: 'You cannot accept your own proposal. Wait for the other person to reply.',
	reject: 'You cannot decline your own proposal. Withdraw it instead.',
	withdraw: 'Only the person who proposed can withdraw it.',
	replace: EXCHANGE_MESSAGES.notAllowed,
	supersede: EXCHANGE_MESSAGES.notAllowed,
	cancel: EXCHANGE_MESSAGES.notAllowed
};

/** Reasons the system cancels with (also the system message posted in the conversation). */
export const CANCEL_REASONS = {
	reservedElsewhere: 'The item was reserved in another conversation.',
	removedByOwner: 'The listing was removed by its owner.',
	removedByAdmin: 'The listing was removed by an administrator.',
	completedExternally: 'The owner marked the item as exchanged elsewhere.',
	overdueAgreed:
		'The exchange was canceled because it was not confirmed within 24 hours of the meeting time.',
	expiredProposal:
		'The proposed meeting time passed without an answer, so the exchange was canceled.'
} as const;

/** System messages recorded after exchange actions. */
export const SYSTEM_MESSAGES = {
	proposed: (name: string, change: boolean) =>
		change ? `${name} proposed a change to the meeting.` : `${name} proposed a meeting time.`,
	accepted: (name: string, change: boolean) =>
		change
			? `${name} accepted the new meeting details.`
			: `${name} accepted the proposal. The listing is reserved.`,
	declined: (name: string, change: boolean) =>
		change
			? `${name} declined the change. The current arrangement stays.`
			: `${name} declined the proposal.`,
	withdrew: (name: string) => `${name} withdrew their proposal.`,
	canceled: (name: string, released: boolean) =>
		released
			? `${name} canceled the exchange. The listing is available again.`
			: `${name} canceled the exchange.`,
	confirmed: (name: string) => `${name} confirmed the exchange happened.`,
	completed: 'Both participants confirmed completion.',
	changeExpired:
		'The proposed change expired because its meeting time passed. The current arrangement stays.',
	listingAvailableAgain: ' The listing is available again.'
} as const;
