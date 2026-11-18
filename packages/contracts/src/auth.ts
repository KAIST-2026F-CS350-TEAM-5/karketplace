/** Paths and request limits from the draft API. Authentication stays server-owned. */
export const AUTH_PATHS = {
	register: '/auth/register',
	verifyEmail: '/auth/verify-email',
	resendVerification: '/auth/resend-code',
	login: '/auth/login',
	logout: '/auth/logout',
	requestPasswordReset: '/auth/request-password-reset',
	resetPassword: '/auth/reset-password',
	getMe: '/me'
} as const;

export const KAIST_EMAIL_PATTERN = /^[^\s@]+@([a-z0-9-]+\.)*kaist\.ac\.kr$/i;
export const EMAIL_MAX = 254;
export const NAME_MIN = 2;
export const NAME_MAX = 50;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX_BYTES = 72;
export const VERIFICATION_CODE_LENGTH = 6;
export const VERIFICATION_CODE_PATTERN = /^\d{6}$/;
export const VERIFICATION_RESEND_INTERVAL_SECONDS = 60;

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
export interface ResetPasswordInput extends VerifyEmailInput {
	password: string;
}
