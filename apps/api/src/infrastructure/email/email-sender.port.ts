/** Account Emails (verification code, password reset, restriction notice). */
export interface EmailMessage {
	to: string;
	subject: string;
	/** Plain text body. */
	text: string;
}

/** Port. Adapter chosen by `EMAIL_SENDER`: `log` (default) or `resend`. */
export abstract class EmailSender {
	abstract send(message: EmailMessage): Promise<void>;
}
