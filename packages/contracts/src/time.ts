/**
 * Calendar-date helpers: days in the service time zone (`SERVICE_TIME_ZONE`, Asia/Seoul, UTC+9
 * with no daylight saving time), and a `yyyy-mm-dd` day as the `Date` that carries a SQL `DATE`.
 */
import type { IsoDate } from './domain.ts';
import { SERVICE_TIME_ZONE } from './limits.ts';

const dateFormat = new Intl.DateTimeFormat('en-CA', {
	timeZone: SERVICE_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** Today's date (`yyyy-mm-dd`) in the service time zone. */
export function serviceToday(now: Date = new Date()): IsoDate {
	return dateFormat.format(now);
}

/**
 * The instant an item request deadline ends: the last millisecond of that day in Korea. A request
 * whose deadline end is in the past is expired.
 */
export function deadlineEndsAt(deadline: IsoDate): Date {
	return new Date(`${deadline}T23:59:59.999+09:00`);
}

/**
 * Midnight UTC at the start of `date`: how a SQL `DATE` is held in a JavaScript `Date`. An invalid
 * `Date` when `date` is not written `yyyy-mm-dd`.
 */
export function utcMidnightOf(date: IsoDate): Date {
	return new Date(`${date}T00:00:00.000Z`);
}

/** The day (`yyyy-mm-dd`) `instant` falls on in UTC; `utcDateOf(utcMidnightOf(d))` is `d`. */
export function utcDateOf(instant: Date): IsoDate {
	return instant.toISOString().slice(0, 10);
}

/** Whether `value` is a `yyyy-mm-dd` that names a day of the calendar (not 30 February). */
export function isCalendarDate(value: string): boolean {
	const midnight = utcMidnightOf(value);
	return !Number.isNaN(midnight.getTime()) && utcDateOf(midnight) === value;
}
