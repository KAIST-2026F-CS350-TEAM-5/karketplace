/**
 * The two EmailSender adapters (SDD 5.8.1): Resend over HTTP, with `fetch`
 * stubbed so nothing leaves the process, and the development sender that prints to the log.
 */
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../src/config/config.schema.js';
import type { EmailMessage } from '../../src/infrastructure/email/email-sender.port.js';
import { LoggingEmailSender } from '../../src/infrastructure/email/logging-email.sender.js';
import { ResendEmailSender } from '../../src/infrastructure/email/resend-email.sender.js';

const config = {
	email: { sender: 'resend', resendApiKey: 're_test_key', from: 'Karketplace <no-reply@test>' }
} as AppConfig;

const message: EmailMessage = {
	to: 'kim@kaist.ac.kr',
	subject: 'Your Karketplace verification code',
	text: 'Your code is 482913. It expires in 10 minutes.'
};

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('NFR-QUAL-06: the Resend adapter delivers an account email through the email service', () => {
	it('posts one request with the API key and the sender, recipient, subject and text', async () => {
		fetchMock.mockResolvedValue(new Response('{"id":"email-1"}', { status: 200 }));

		await new ResendEmailSender(config).send(message);

		expect(fetchMock).toHaveBeenCalledOnce();
		const [url, init] = fetchMock.mock.calls[0]!;
		expect(url).toBe('https://api.resend.com/emails');
		expect(init?.method).toBe('POST');
		expect(init?.headers).toEqual({
			Authorization: 'Bearer re_test_key',
			'Content-Type': 'application/json'
		});
		expect(JSON.parse(init?.body as string)).toEqual({
			from: 'Karketplace <no-reply@test>',
			to: ['kim@kaist.ac.kr'],
			subject: 'Your Karketplace verification code',
			text: 'Your code is 482913. It expires in 10 minutes.'
		});
		expect(init?.signal).toBeInstanceOf(AbortSignal);
	});

	it('fails the send when the service refuses it', async () => {
		vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
		fetchMock.mockResolvedValue(new Response('rate limited', { status: 429 }));

		await expect(new ResendEmailSender(config).send(message)).rejects.toThrow(
			'Resend responded 429'
		);
	});
});

describe('NFR-SEC-01: a refused email does not put its content in the log', () => {
	it('logs the HTTP status only, never the recipient, subject or code', async () => {
		const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
		fetchMock.mockResolvedValue(new Response('invalid from address', { status: 422 }));

		await expect(new ResendEmailSender(config).send(message)).rejects.toThrow();

		expect(error).toHaveBeenCalledOnce();
		const line = error.mock.calls.flat().map(String).join(' ');
		expect(line).toContain('HTTP 422');
		for (const secret of ['482913', 'kim@kaist.ac.kr', 'verification code', 're_test_key']) {
			expect(line).not.toContain(secret);
		}
	});
});

describe('FR-AUTH-03: the development sender prints the verification email to the server log', () => {
	it('writes the recipient, subject and text in one log line and sends nothing', async () => {
		const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

		await new LoggingEmailSender().send(message);

		expect(log).toHaveBeenCalledOnce();
		expect(log.mock.calls[0]![0]).toBe(
			'To: kim@kaist.ac.kr\nSubject: Your Karketplace verification code\n\n' +
				'Your code is 482913. It expires in 10 minutes.'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
