const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const date = new Intl.DateTimeFormat('en-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' });

export function marketAge(iso: string): string {
	const elapsed = Math.max(0, Date.now() - new Date(iso).getTime()) / 1000;
	if (elapsed < 60) return 'Just now';
	if (elapsed < 3600) return relative.format(-Math.floor(elapsed / 60), 'minute');
	if (elapsed < 86400) return relative.format(-Math.floor(elapsed / 3600), 'hour');
	if (elapsed < 86400 * 30) return relative.format(-Math.floor(elapsed / 86400), 'day');
	return date.format(new Date(iso));
}
