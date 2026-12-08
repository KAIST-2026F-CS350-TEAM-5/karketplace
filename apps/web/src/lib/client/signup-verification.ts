import type { EvaluationRegistration } from '@karketplace/contracts';
import { createContext } from 'svelte';

export interface SignupVerification {
	receipt: (EvaluationRegistration & { signInEmail: string }) | null;
}

export const [getSignupVerification, setSignupVerification] = createContext<SignupVerification>();
