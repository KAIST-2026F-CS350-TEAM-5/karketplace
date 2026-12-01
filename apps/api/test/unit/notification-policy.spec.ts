/**
 * Notification texts (`notification.policy.ts`): the message preview in a MESSAGE notification.
 */
import { describe, expect, it } from 'vitest';
import { messagePreview } from '../../src/modules/notifications/notification.policy.js';

describe('FR-MSG-04: a message notification previews the text, shortened to 80 characters', () => {
	it('keeps a text of 80 characters whole and shortens a longer one to 77 and an ellipsis', () => {
		expect(messagePreview('a'.repeat(80))).toBe('a'.repeat(80));
		expect(messagePreview('a'.repeat(81))).toBe(`${'a'.repeat(77)}…`);
	});

	it('counts Korean text by its characters', () => {
		const text = '책상 램프 아직 있나요? '.repeat(10);

		expect(Array.from(messagePreview(text))).toHaveLength(78);
	});

	it('never cuts an emoji in half where the text is shortened', () => {
		const preview = messagePreview(`${'a'.repeat(76)}😀${'b'.repeat(10)}`);

		expect(preview.isWellFormed()).toBe(true);
		expect(preview).toBe(`${'a'.repeat(76)}😀…`);
	});

	it('keeps an emoji made of several code points whole', () => {
		const family = '👩‍👩‍👧';
		const preview = messagePreview(`${'a'.repeat(76)}${family}${'b'.repeat(10)}`);

		expect(preview).toBe(`${'a'.repeat(76)}${family}…`);
	});
});
