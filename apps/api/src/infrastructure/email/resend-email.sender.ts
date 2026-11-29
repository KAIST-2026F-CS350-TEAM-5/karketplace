import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { EmailSender, type EmailMessage } from './email-sender.port.js';

/** Delivers through the Resend REST API (https://resend.com/docs/api-reference/emails/send-email). */
@Injectable()
export class ResendEmailSender extends EmailSender {
	private readonly logger = new Logger('Email');

	constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
		super();
	}

	async send(message: EmailMessage): Promise<void> {
		const response = await fetch('https://api.resend.com/emails', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${this.config.email.resendApiKey}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				from: this.config.email.from,
				to: [message.to],
				subject: message.subject,
				text: message.text
			}),
			signal: AbortSignal.timeout(10_000)
		});
		if (!response.ok) {
			// Never log the body we sent (it may hold a code).
			this.logger.error(`Resend refused an email: HTTP ${response.status}`);
			throw new Error(`Resend responded ${response.status}`);
		}
	}
}
