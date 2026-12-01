/**
 * Decisions for report submissions, administrator actions and account restrictions.
 */
import type {
	ModerationActionType,
	ReportStatus,
	ReportTargetType,
	RestrictionScope
} from '@karketplace/contracts';

export const MODERATION_MESSAGES = {
	targetMissing: 'The reported item no longer exists.',
	ownContent: 'You cannot report your own content.',
	duplicate: 'You already reported this. An administrator will review it.',
	reportMissing: 'This report does not exist.',
	resolved: 'This report is already resolved.',
	userHasNoContent: 'A user report has no content to remove. Restrict the account instead.',
	notTargetOwner: 'Restrictions apply to the account involved in this report.',
	accountMissing: 'This account no longer exists.',
	adminAccount: 'Administrator accounts cannot be restricted here.',
	restrictionNotActive: 'This restriction is not active.',
	adminsOnly: 'Only administrators can use moderation tools.',
	liftedDefaultNote: 'Restriction lifted.'
} as const;

/** What an administrator can do to a report. */
export type ModerationVerb = 'removeContent' | 'restrict' | 'liftRestriction' | 'resolve';

export type ModerationDecision =
	| { ok: true }
	| { ok: false; code: 'CONFLICT' | 'VALIDATION'; message: string };

export interface ReportFacts {
	status: ReportStatus;
	targetType: ReportTargetType;
}

/**
 * Whether `verb` is allowed on the report. One table for the server and for anything that shows
 * the options (a resolved report allows nothing; a user report has no content to remove).
 */
export function moderationDecision(verb: ModerationVerb, report: ReportFacts): ModerationDecision {
	if (report.status !== 'OPEN')
		return { ok: false, code: 'CONFLICT', message: MODERATION_MESSAGES.resolved };
	if (verb === 'removeContent' && report.targetType === 'USER') {
		return { ok: false, code: 'VALIDATION', message: MODERATION_MESSAGES.userHasNoContent };
	}
	return { ok: true };
}

/* ---------- reporting ---------- */

/** `createReport` after the target was found: own content first, then the duplicate check. */
export function reportDecision(
	reporterId: string,
	targetOwnerId: string,
	hasOpenReport: boolean
): { ok: true } | { ok: false; code: 'VALIDATION' | 'CONFLICT'; message: string } {
	if (reporterId === targetOwnerId)
		return { ok: false, code: 'VALIDATION', message: MODERATION_MESSAGES.ownContent };
	if (hasOpenReport) return { ok: false, code: 'CONFLICT', message: MODERATION_MESSAGES.duplicate };
	return { ok: true };
}

/* ---------- content removal ---------- */

export function removalActionType(
	targetType: Exclude<ReportTargetType, 'USER'>
): Extract<ModerationActionType, 'REMOVE_LISTING' | 'REMOVE_REQUEST'> {
	return targetType === 'LISTING' ? 'REMOVE_LISTING' : 'REMOVE_REQUEST';
}

/* ---------- restrictions ---------- */

/** `moderateRestrict` checks after the report checks, in the route comment's order. */
export function restrictDecision(
	report: { targetOwnerId: string },
	userId: string,
	account: { role: 'STUDENT' | 'ADMIN' } | null
): { ok: true } | { ok: false; code: 'VALIDATION' | 'NOT_FOUND' | 'FORBIDDEN'; message: string } {
	if (userId !== report.targetOwnerId)
		return { ok: false, code: 'VALIDATION', message: MODERATION_MESSAGES.notTargetOwner };
	if (!account)
		return { ok: false, code: 'NOT_FOUND', message: MODERATION_MESSAGES.accountMissing };
	// Administrators (the acting one included) are never restricted from here.
	if (account.role === 'ADMIN')
		return { ok: false, code: 'FORBIDDEN', message: MODERATION_MESSAGES.adminAccount };
	return { ok: true };
}

const DAY_MS = 86_400_000;

/** Ends `durationDays` days after `now`, or never (`null`) for a permanent restriction. */
export function restrictionEnd(now: Date, durationDays: number | null): Date | null {
	return durationDays === null ? null : new Date(now.getTime() + durationDays * DAY_MS);
}

/** Matches the web's `RESTRICTION_SCOPE_LABELS`. */
export const SCOPE_LABELS: Record<RestrictionScope, string> = {
	POST_CONTENT: 'Posting listings and requests',
	COMMUNICATE: 'Messaging and responding',
	TRANSACT: 'Arranging exchanges',
	ALL: 'All student actions'
};

/** "{scope} restricted for N days." / "{scope} restricted until an administrator lifts it." */
export function restrictionNote(scope: RestrictionScope, durationDays: number | null): string {
	const duration =
		durationDays === null
			? 'until an administrator lifts it'
			: `for ${durationDays} ${durationDays === 1 ? 'day' : 'days'}`;
	return `${SCOPE_LABELS[scope]} restricted ${duration}.`;
}

/** `moderateLiftRestriction`: only a restriction of the report's target owner still in force. */
export function canLift(
	restriction: { userId: string; revokedAt: Date | null; endsAt: Date | null } | null,
	targetOwnerId: string,
	now: Date
): boolean {
	return (
		restriction !== null &&
		restriction.userId === targetOwnerId &&
		restriction.revokedAt === null &&
		(restriction.endsAt === null || restriction.endsAt.getTime() > now.getTime())
	);
}

export function liftNote(note: string): string {
	return note.trim() || MODERATION_MESSAGES.liftedDefaultNote;
}

/* ---------- resolving ---------- */

/** Resolving a report nobody acted on records NO_ACTION with the resolution note. */
export function needsNoActionRecord(actionCount: number): boolean {
	return actionCount === 0;
}
