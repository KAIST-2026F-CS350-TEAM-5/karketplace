/** Authentication paths and inputs. Field limits are in `limits.ts`; the API owns every check. */
export const AUTH_PATHS = {
	register: '/auth/register',
	registerEvaluation: '/auth/evaluation-registration',
	verifyEmail: '/auth/verify-email',
	resendVerification: '/auth/resend-code',
	login: '/auth/login',
	logout: '/auth/logout',
	requestPasswordReset: '/auth/request-password-reset',
	requestEvaluationPasswordReset: '/auth/evaluation-password-reset',
	resetPassword: '/auth/reset-password',
	getMe: '/me'
} as const;

export interface EmailInput {
	email: string;
}
export interface VerifyEmailInput extends EmailInput {
	code: string;
}
export interface LoginInput extends EmailInput {
	password: string;
}
export interface RegisterInput extends LoginInput {
	name: string;
}

export interface EvaluationRegistration extends EmailInput {
	verificationCode: string;
}

/** `email` is the evaluation account's generated address, the one `resetPassword` takes. */
export interface EvaluationPasswordReset extends EmailInput {
	resetCode: string;
}

export const EVALUATION_EMAIL_DOMAIN = 'karketplace.invalid';

export function isEvaluationEmail(email: string): boolean {
	return /^evaluation-(?:[a-f0-9]{16}|[a-f0-9]{32})@karketplace\.invalid$/.test(email);
}

export interface ResetPasswordInput extends VerifyEmailInput {
	password: string;
}
