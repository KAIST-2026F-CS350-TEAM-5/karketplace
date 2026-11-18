import {
	EMAIL_MAX,
	KAIST_EMAIL_PATTERN,
	NAME_MAX,
	NAME_MIN,
	PASSWORD_MAX_BYTES,
	PASSWORD_MIN,
	VERIFICATION_CODE_PATTERN,
	type Result
} from '@karketplace/contracts';

export function field(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export function normalizedEmail(form: FormData): string {
	return field(form, 'email').trim().toLowerCase();
}

export function emailError(email: string, kaist = true): string | undefined {
	if (!email) return 'Enter your KAIST email.';
	if (email.length > EMAIL_MAX || (kaist && !KAIST_EMAIL_PATTERN.test(email))) {
		return 'Use your KAIST email address ending in kaist.ac.kr.';
	}
}

export function nameError(name: string): string | undefined {
	if (name.length < NAME_MIN) return `Enter at least ${NAME_MIN} characters.`;
	if (name.length > NAME_MAX) return `Use no more than ${NAME_MAX} characters.`;
}

export function passwordError(password: string, isNew = true): string | undefined {
	if (!password) return 'Enter your password.';
	if (isNew && password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
	if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
		return isNew ? 'Use a shorter password (at most 72 bytes).' : 'Email or password is incorrect.';
	}
}

export function codeError(code: string): string | undefined {
	if (!VERIFICATION_CODE_PATTERN.test(code)) return 'Enter the 6-digit code.';
}

export function invalidFields(fields: Record<string, string | undefined>): Result<never> | null {
	const fieldErrors: Record<string, string> = {};
	for (const [name, message] of Object.entries(fields)) {
		if (message) fieldErrors[name] = message;
	}
	if (!Object.keys(fieldErrors).length) return null;
	return {
		ok: false,
		error: { code: 'VALIDATION', message: 'Check the highlighted fields.', fieldErrors }
	};
}
