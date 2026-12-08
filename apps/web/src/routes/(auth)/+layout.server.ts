import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => ({
	evaluationSignup: process.env.PUBLIC_EVALUATION_SIGNUP === 'true'
});
