import { EVALUATION_EMAIL_DOMAIN } from '@karketplace/contracts';
import { createHmac, hkdfSync } from 'node:crypto';

/** Relates a sign-in address to a test identity without storing it as a verified email. */
export function evaluationEmail(signInEmail: string, secret: Uint8Array): string {
	const key = Buffer.from(
		hkdfSync('sha256', secret, Buffer.alloc(0), 'karketplace:evaluation-email', 32)
	);
	const tag = createHmac('sha256', key).update(signInEmail).digest('hex').slice(0, 32);
	return `evaluation-${tag}@${EVALUATION_EMAIL_DOMAIN}`;
}
