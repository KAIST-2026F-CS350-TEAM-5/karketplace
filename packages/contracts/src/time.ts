/**
 * Calendar-date helpers in the service time zone (`SERVICE_TIME_ZONE`, Asia/Seoul, UTC+9 with no
 * daylight saving time).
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
