/**
 * Product limits both sides enforce. The API is the authority; the web app uses the same values for
 * hints, counters and early checks. User-facing labels stay in the web app.
 */

/* ---------- listings and images ---------- */

/** At most 7 photos per listing, at least one. */
export const MAX_LISTING_IMAGES = 7;
export const MIN_LISTING_IMAGES = 1;
/** Largest accepted upload, per file. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** The API re-encodes uploads to WebP with the long side capped at this many pixels. */
export const STORED_IMAGE_MAX_EDGE = 2048;
/** Multipart form field that carries the file on `POST /uploads/images`. */
export const IMAGE_UPLOAD_FIELD = 'file';
export const IMAGE_ALT_MAX = 200;

export const LISTING_TITLE_MAX = 80;
export const LISTING_DESCRIPTION_MAX = 2000;
/** Upper bound for a sale price and an item request budget, in KRW. */
export const MAX_PRICE_KRW = 10_000_000;

/* ---------- item requests, messages, exchange ---------- */

export const REQUEST_TITLE_MAX = 80;
export const REQUEST_DESCRIPTION_MAX = 1000;
export const MESSAGE_MAX = 1000;
export const PROPOSAL_LOCATION_MAX = 120;
export const PROPOSAL_NOTE_MAX = 200;

/* ---------- reviews, reports, moderation ---------- */

/** Feedback said "20–30 characters"; 30 is the maximum review comment length. */
export const REVIEW_COMMENT_MAX = 30;
export const REVIEW_RATING_MIN = 1;
export const REVIEW_RATING_MAX = 5;
/** Deleted reviews are kept this long, then purged by an API job. */
export const REVIEW_SOFT_DELETE_RETENTION_DAYS = 7;
export const REPORT_DETAILS_MAX = 1000;
export const MODERATION_NOTE_MAX = 1000;
export const RESTRICTION_REASON_MAX = 1000;
/** Restriction lengths offered to administrators; `null` (permanent) is offered as well. */
export const RESTRICTION_DURATION_DAYS = [1, 3, 7, 30] as const;
/** Longest temporary restriction the API accepts. */
export const RESTRICTION_DURATION_MAX_DAYS = 3650;

/* ---------- accounts ---------- */

/** KAIST-domain email: `@kaist.ac.kr` or any `*.kaist.ac.kr` subdomain. */
export const KAIST_EMAIL_PATTERN = /^[^\s@]+@([a-z0-9-]+\.)*kaist\.ac\.kr$/i;
export const EMAIL_MAX = 254;
export const NAME_MIN = 2;
export const NAME_MAX = 50;
export const PASSWORD_MIN = 8;
/** bcrypt reads only the first 72 bytes, so longer passwords are rejected (SDD 5.8.2). */
export const PASSWORD_MAX_BYTES = 72;
export const VERIFICATION_CODE_LENGTH = 6;
export const VERIFICATION_CODE_PATTERN = /^\d{6}$/;
/** A verification or password-reset code is valid this long after it is issued (SDD 5.7.3). */
export const VERIFICATION_CODE_TTL_SECONDS = 10 * 60;
/** Wrong guesses allowed per issued code before it is spent (SDD 5.7.3). */
export const VERIFICATION_MAX_ATTEMPTS = 5;
/** Minimum gap between two codes for the same address (SDD 5.7.3). */
export const VERIFICATION_RESEND_INTERVAL_SECONDS = 60;
/** Lifetime of the JWE access token; it is not renewed (no refresh token). */
export const SESSION_TTL_DAYS = 30;

/* ---------- time ---------- */

/**
 * Time zone that defines calendar dates (item request deadlines, "today"). KAIST is in Korea, so a
 * deadline `2026-11-20` ends at 2026-11-20T23:59:59.999 Korea time.
 */
export const SERVICE_TIME_ZONE = 'Asia/Seoul';
/** An agreed transaction is canceled this many hours after its scheduled time unless both confirmed. */
export const OVERDUE_EXCHANGE_GRACE_HOURS = 24;

/* ---------- lists ---------- */

export const PAGE_LIMIT_DEFAULT = 20;
export const PAGE_LIMIT_MAX = 100;
export const CURSOR_MAX = 512;
export const SEARCH_QUERY_MAX = 100;
