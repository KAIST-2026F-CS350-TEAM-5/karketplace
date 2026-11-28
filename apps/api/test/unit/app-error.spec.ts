import { describe, expect, it } from 'vitest';
import {
	AppError,
	conflict,
	duplicateEmail,
	expiredCode,
	forbidden,
	invalidCode,
	invalidCredentials,
	isAppError,
	notFound,
	rateLimited,
	restricted,
	storageFull,
	unauthenticated,
	unverified,
	validation
} from '../../src/common/errors/app-error.js';

describe('NFR-QUAL-03: every failure carries a contract error code and its HTTP status', () => {
	it.each([
		['validation', validation('Check the highlighted fields.'), 'VALIDATION', 400],
		['invalidCode', invalidCode('That code is not right.'), 'INVALID_CODE', 400],
		['expiredCode', expiredCode('That code has expired.'), 'EXPIRED_CODE', 400],
		['unauthenticated', unauthenticated(), 'UNAUTHENTICATED', 401],
		['invalidCredentials', invalidCredentials(), 'INVALID_CREDENTIALS', 401],
		['forbidden', forbidden(), 'FORBIDDEN', 403],
		['restricted', restricted('Posting is restricted until 1 Dec.'), 'RESTRICTED', 403],
		['unverified', unverified(), 'UNVERIFIED', 403],
		['notFound', notFound(), 'NOT_FOUND', 404],
		['conflict', conflict('This listing is already removed.'), 'CONFLICT', 409],
		['duplicateEmail', duplicateEmail('Already registered.'), 'DUPLICATE_EMAIL', 409],
		['rateLimited', rateLimited('Try again later.', 30), 'RATE_LIMITED', 429],
		['storageFull', storageFull(), 'STORAGE_FULL', 507]
	])('%s → %s %i', (_name, error, code, status) => {
		expect(error).toBeInstanceOf(AppError);
		expect(error.code).toBe(code);
		expect(error.status).toBe(status);
	});

	it('maps an UNKNOWN error to 500', () => {
		expect(new AppError('UNKNOWN', 'Something went wrong.').status).toBe(500);
	});

	it('gives the common failures a user-facing default message', () => {
		expect(notFound().message).toBe('This item does not exist.');
		expect(forbidden().message).toBe('You are not allowed to do this.');
		expect(unauthenticated().message).toBe('Sign in to continue.');
		expect(invalidCredentials().message).toBe('Email or password is incorrect.');
		expect(unverified().message).toBe('Verify your email before signing in.');
		expect(storageFull().message).toBe('The photo could not be stored. Try again later.');
	});

	it('keeps field errors only when there are some', () => {
		expect(validation('Check the title.', { title: 'Enter a title.' }).fieldErrors).toEqual({
			title: 'Enter a title.'
		});
		expect(validation('Check the form.', {}).fieldErrors).toBeUndefined();
		expect(validation('Check the form.').fieldErrors).toBeUndefined();
	});

	it.each([
		[30, 30],
		[2.1, 3],
		[0, 1],
		[-5, 1]
	])('turns a retry delay of %s s into Retry-After %i', (seconds, retryAfter) => {
		expect(rateLimited('Try again later.', seconds).retryAfter).toBe(retryAfter);
	});

	it('keeps the cause for the server log', () => {
		const cause = new Error('S3 said no');
		expect(storageFull(undefined, cause).cause).toBe(cause);
		expect(conflict('Taken.').cause).toBeUndefined();
	});

	it('tells AppErrors apart from any other thrown value', () => {
		expect(isAppError(notFound())).toBe(true);
		expect(isAppError(new Error('This item does not exist.'))).toBe(false);
		expect(isAppError({ code: 'NOT_FOUND', message: 'x' })).toBe(false);
	});
});
