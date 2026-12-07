import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import {
	REVIEW_COMMENT_MAX,
	REVIEW_RATING_MAX,
	REVIEW_RATING_MIN,
	ReviewSchema,
	toFieldErrors
} from '../src/index.ts';

const fieldErrorsOf = (input: unknown) => {
	const result = v.safeParse(ReviewSchema, input);
	assert.equal(result.success, false, JSON.stringify(input));
	return toFieldErrors(result.issues);
};

test('FR-REV-02: a review takes a whole number of stars from 1 to 5', () => {
	assert.equal(REVIEW_RATING_MIN, 1);
	assert.equal(REVIEW_RATING_MAX, 5);
	for (const rating of [1, 2, 3, 4, 5])
		assert.equal(v.parse(ReviewSchema, { rating }).rating, rating);
	for (const rating of [0, 6, -1, 4.5, '5', null, undefined])
		assert.deepEqual(fieldErrorsOf({ rating }), {
			rating: 'Choose a rating from 1 to 5 stars.'
		});
});

test('FR-REV-02: the comment is optional and at most 30 characters', () => {
	assert.equal(REVIEW_COMMENT_MAX, 30);
	assert.deepEqual(v.parse(ReviewSchema, { rating: 5 }), { rating: 5, comment: null });
	assert.equal(v.parse(ReviewSchema, { rating: 5, comment: '   ' }).comment, null);
	const longest = 'x'.repeat(REVIEW_COMMENT_MAX);
	assert.equal(v.parse(ReviewSchema, { rating: 5, comment: longest }).comment, longest);
	assert.equal(v.parse(ReviewSchema, { rating: 5, comment: `  ${longest}  ` }).comment, longest);
	assert.deepEqual(fieldErrorsOf({ rating: 5, comment: `${longest}x` }), {
		comment: 'The comment is too long.'
	});
});
