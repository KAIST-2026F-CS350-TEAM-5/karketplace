declare global {
	namespace App {
		interface PageState {
			/** Navigation metadata only. Credentials and codes stay in their forms. */
			authEmail?: string;
			authNotice?: 'verified' | 'evaluationVerified' | 'reset';
			authResendAt?: number;
		}
	}
}

export {};
