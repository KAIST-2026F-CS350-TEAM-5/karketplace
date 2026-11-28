import { Injectable, Logger } from '@nestjs/common';
import { EmailSender, type EmailMessage } from './email-sender.port.js';

/**
 * Development adapter: prints the whole email (recipient, subject, body) to the server log. This
 * is how verification and reset codes are read locally; it is the only place a code is logged.
 */
@Injectable()
export class LoggingEmailSender extends EmailSender {
	private readonly logger = new Logger('Email');

	async send(message: EmailMessage): Promise<void> {
		this.logger.log(`To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`);
	}
}
