import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	evaluationSignup: process.env.PUBLIC_EVALUATION_SIGNUP === 'true'
});
