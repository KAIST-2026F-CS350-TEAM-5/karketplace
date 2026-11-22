/** Authentication paths and inputs. Field limits are in `limits.ts`; the API owns every check. */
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
