import { describe, expect, it } from 'vitest';
import { escapeLike } from '../../src/common/persistence/like.js';

describe('FR-DISC-02: keyword search matches % and _ as ordinary characters', () => {
	it.each([
		['desk lamp', 'desk lamp'],
		['50% off', '50\\% off'],
		['usb_c cable', 'usb\\_c cable'],
		['C:\\temp', 'C:\\\\temp'],
		['%_\\', '\\%\\_\\\\'],
		['', '']
	])('%j becomes %j', (text, pattern) => {
		expect(escapeLike(text)).toBe(pattern);
	});
});
