import type { EvaluationPasswordReset } from '@karketplace/contracts';
import { createContext } from 'svelte';

/** An evaluation account's on-screen reset code, kept from the request screen to the reset one. */
export interface PasswordResetCode {
	receipt: (EvaluationPasswordReset & { signInEmail: string }) | null;
}

export const [getPasswordResetCode, setPasswordResetCode] = createContext<PasswordResetCode>();
