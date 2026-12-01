import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import {
	CURSOR_MAX,
	PAGE_LIMIT_DEFAULT,
	PAGE_LIMIT_MAX,
	EmailSchema,
	LoginSchema,
	PageQuerySchema,
	RegisterSchema,
	ResetPasswordSchema,
	VerifyEmailSchema,
	deadlineEndsAt,
	serviceToday,
	toFieldErrors
} from '../src/index.ts';

test('a list query defaults to 20 items and accepts a query-string number', () => {
	assert.deepEqual(v.parse(PageQuerySchema, {}), { limit: PAGE_LIMIT_DEFAULT });
	assert.deepEqual(v.parse(PageQuerySchema, { limit: ' 50 ', cursor: 'abc' }), {
		limit: 50,
		cursor: 'abc'
	});
	assert.equal(v.parse(PageQuerySchema, { limit: PAGE_LIMIT_MAX }).limit, 100);
});

test('a list query refuses a page size outside 1 to 100', () => {
	for (const limit of [0, 101, 1.5, '-1', 'ten', '', null])
		assert.equal(v.safeParse(PageQuerySchema, { limit }).success, false, String(limit));
});

test('a list query refuses an empty or oversized cursor', () => {
	assert.equal(v.safeParse(PageQuerySchema, { cursor: '' }).success, false);
	assert.equal(v.safeParse(PageQuerySchema, { cursor: 'c'.repeat(CURSOR_MAX) }).success, true);
	assert.equal(v.safeParse(PageQuerySchema, { cursor: 'c'.repeat(CURSOR_MAX + 1) }).success, false);
});

test('unknown query keys are dropped', () => {
	assert.deepEqual(v.parse(PageQuerySchema, { limit: 5, ownerId: 'someone-else' }), { limit: 5 });
});

test('NFR-QUAL-03: schema issues become one message per top-level field', () => {
	const result = v.safeParse(PageQuerySchema, { limit: 0, cursor: '' });
	assert.equal(result.success, false);
	assert.deepEqual(toFieldErrors(result.issues ?? []), {
		limit: 'Use a page size from 1 to 100.',
		cursor: 'This page link is not valid.'
	});
});

test('field errors keep the first message, follow aliases and skip issues without a field', () => {
	assert.deepEqual(
		toFieldErrors(
			[
				{ message: 'first', path: [{ key: 'price' }] },
				{ message: 'second', path: [{ key: 'price' }] },
				{ message: 'nested', path: ['images', 0, 'alt'] },
				{ message: 'index', path: [3] },
				{ message: 'whole body' },
				{ message: 'symbol key', path: [{ key: Symbol('x') }] }
			],
			{ images: 'photos' }
		),
		{ price: 'first', photos: 'nested', '3': 'index' }
	);
});

test('the service day and a deadline end follow Korea time', () => {
	assert.equal(serviceToday(new Date('2026-11-20T14:59:59Z')), '2026-11-20');
	assert.equal(serviceToday(new Date('2026-11-20T15:00:00Z')), '2026-11-21');
	assert.equal(deadlineEndsAt('2026-11-20').toISOString(), '2026-11-20T14:59:59.999Z');
});

/* ---------- authentication ---------- */

const registration = { name: 'Kim Student', email: 'kim@kaist.ac.kr', password: 'long enough' };

test('NFR-QUAL-03: authentication forms refuse email text the database cannot store', () => {
	const input = { ...registration, email: 'kim\u0000@kaist.ac.kr', code: '012345' };
	for (const schema of [
		RegisterSchema,
		LoginSchema,
		EmailSchema,
		VerifyEmailSchema,
		ResetPasswordSchema
	]) {
		const result = v.safeParse(schema, input);
		assert.equal(result.success, false);
		assert.deepEqual(toFieldErrors(result.issues ?? []), {
			email: 'Remove unsupported characters from the email address.'
		});
	}
});

test('FR-AUTH-01: registration takes a KAIST address, trimmed and lower-cased', () => {
	for (const email of ['kim@kaist.ac.kr', 'kim@cs.kaist.ac.kr', ' Kim@KAIST.AC.KR '])
		assert.equal(
			v.parse(RegisterSchema, { ...registration, email }).email,
			email.trim().toLowerCase()
		);
	for (const email of [
		'kim@gmail.com',
		'kim@notkaist.ac.kr',
		'kim@kaist.ac.kr.example.com',
		'kim@kaist.ac',
		'kim kaist.ac.kr',
		`${'k'.repeat(250)}@kaist.ac.kr`
	]) {
		const result = v.safeParse(RegisterSchema, { ...registration, email });
		assert.equal(result.success, false, email);
		assert.deepEqual(toFieldErrors(result.issues ?? []), {
			email: 'Use your KAIST email address ending in kaist.ac.kr.'
		});
	}
});

test('FR-AUTH-09: a password has 8 characters to 72 bytes and keeps its spaces', () => {
	const password = (value: string) =>
		v.safeParse(RegisterSchema, { ...registration, password: value });

	assert.equal(password('  8 long  ').output?.password, '  8 long  ');
	assert.equal(password('a'.repeat(72)).success, true);
	assert.equal(password('가'.repeat(24)).success, true, '72 bytes of Hangul');
	assert.deepEqual(toFieldErrors(password('seven c').issues ?? []), {
		password: 'Use at least 8 characters.'
	});
	assert.deepEqual(toFieldErrors(password('가'.repeat(25)).issues ?? []), {
		password: 'Use a shorter password (at most 72 bytes).'
	});
});

test('FR-AUTH-09: a name is trimmed and 2 to 50 characters long', () => {
	const name = (value: string) => v.safeParse(RegisterSchema, { ...registration, name: value });

	assert.equal(name('  Kim  ').output?.name, 'Kim');
	assert.equal(name('x'.repeat(50)).success, true);
	assert.deepEqual(toFieldErrors(name(' K ').issues ?? []), {
		name: 'Enter your name (at least 2 characters).'
	});
	assert.deepEqual(toFieldErrors(name('x'.repeat(51)).issues ?? []), {
		name: 'Keep your name under 50 characters.'
	});
});

test('FR-AUTH-05: a code is six digits, surrounding spaces ignored', () => {
	const verify = (value: unknown) =>
		v.safeParse(VerifyEmailSchema, { email: 'kim@kaist.ac.kr', code: value });

	assert.deepEqual(verify(' 012345 ').output, { email: 'kim@kaist.ac.kr', code: '012345' });
	for (const value of ['12345', '1234567', '12a456', '12 456', 123456])
		assert.deepEqual(toFieldErrors(verify(value).issues ?? []), {
			code: 'The code has 6 digits.'
		});
	assert.deepEqual(
		toFieldErrors(v.safeParse(ResetPasswordSchema, { ...registration, code: 'abc' }).issues ?? []),
		{ code: 'Enter the 6-digit code.' }
	);
});

test('FR-AUTH-06: resend and reset requests take only a KAIST address', () => {
	assert.deepEqual(v.parse(EmailSchema, { email: ' KIM@kaist.ac.kr', name: 'dropped' }), {
		email: 'kim@kaist.ac.kr'
	});
	assert.equal(v.safeParse(EmailSchema, { email: 'kim@gmail.com' }).success, false);
});

test('FR-AUTH-08: sign-in needs an email and a password, any domain, nothing checked further', () => {
	assert.deepEqual(v.parse(LoginSchema, { email: ' Kim@Gmail.com ', password: ' x ' }), {
		email: 'kim@gmail.com',
		password: ' x '
	});
	assert.deepEqual(toFieldErrors(v.safeParse(LoginSchema, {}).issues ?? []), {
		email: 'Enter your email.',
		password: 'Enter your password.'
	});
	assert.deepEqual(
		toFieldErrors(v.safeParse(LoginSchema, { email: ' ', password: '' }).issues ?? []),
		{ email: 'Enter your email.', password: 'Enter your password.' }
	);
	// bcrypt cannot have stored a longer password, so the answer is the wrong-password one.
	assert.deepEqual(
		toFieldErrors(
			v.safeParse(LoginSchema, { email: 'kim@kaist.ac.kr', password: 'x'.repeat(73) }).issues ?? []
		),
		{ password: 'Email or password is incorrect.' }
	);
});

test('NFR-QUAL-03: a missing field answers with that field’s own message', () => {
	const result = v.safeParse(RegisterSchema, {});
	assert.equal(result.success, false);
	assert.deepEqual(toFieldErrors(result.issues ?? []), {
		name: 'Enter your name (at least 2 characters).',
		email: 'Enter your email.',
		password: 'Use at least 8 characters.'
	});
	assert.deepEqual(toFieldErrors(v.safeParse(ResetPasswordSchema, {}).issues ?? []), {
		email: 'Enter your email.',
		code: 'Enter the 6-digit code.',
		password: 'Use at least 8 characters.'
	});
});

test('NFR-QUAL-03: a body that is not an object keeps one message and no field', () => {
	const result = v.safeParse(EmailSchema, 'kim@kaist.ac.kr');
	assert.equal(result.success, false);
	assert.deepEqual(toFieldErrors(result.issues ?? []), {});
	assert.match(result.issues?.[0]?.message ?? '', /Expected Object/);
});
