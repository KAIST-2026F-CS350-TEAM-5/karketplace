/**
 * The API's configuration: read from `process.env` once, validated with Valibot, then injected
 * with `@Inject(APP_CONFIG)` (type `AppConfig`). Nothing else reads `process.env`.
 */
import * as v from 'valibot';
import { setPublicBasePath } from '../common/http/public-path.js';

const bool = (fallback: boolean) =>
	v.pipe(
		v.optional(v.picklist(['true', 'false', '1', '0', '']), fallback ? 'true' : 'false'),
		v.transform((value) => (value === '' ? fallback : value === 'true' || value === '1'))
	);

const required = (name: string) =>
	v.pipe(v.string(`${name} is required`), v.nonEmpty(`${name} is required`));

const url = (name: string) => v.pipe(required(name), v.url(`${name} must be a URL`));

/** `http(s)://host[:port]` exactly as a browser sends it in the `Origin` header. */
function isOrigin(value: string): boolean {
	if (!URL.canParse(value)) return false;
	const { protocol, origin } = new URL(value);
	return (protocol === 'http:' || protocol === 'https:') && origin === value;
}

/** "entry 2 of 3 is not an origin": positions count from 1, empty entries included. */
function notOrigins(entries: readonly string[]): string {
	const positions = entries.flatMap((entry, index) =>
		entry !== '' && !isOrigin(entry) ? [index + 1] : []
	);
	return positions.length === 1
		? `entry ${positions[0]} of ${entries.length} is not an origin`
		: `entries ${positions.join(', ')} of ${entries.length} are not origins`;
}

const ConfigSchema = v.pipe(
	v.object({
		NODE_ENV: v.optional(v.picklist(['development', 'production']), 'development'),
		PORT: v.pipe(
			v.optional(v.string(), '3001'),
			v.transform(Number),
			// One check, so a bad value is reported once rather than as three separate issues.
			v.check(
				(port) => Number.isInteger(port) && port >= 1 && port <= 65535,
				'PORT must be an integer from 1 to 65535'
			)
		),
		LOG_FORMAT: v.optional(v.picklist(['text', 'json']), 'text'),
		TRUST_PROXY: bool(false),
		DATABASE_URL: url('DATABASE_URL'),
		VALKEY_URL: url('VALKEY_URL'),
		S3_ENDPOINT: url('S3_ENDPOINT'),
		S3_ACCESS_KEY: required('S3_ACCESS_KEY'),
		S3_SECRET_KEY: required('S3_SECRET_KEY'),
		S3_BUCKET: v.optional(required('S3_BUCKET'), 'karketplace-images'),
		S3_REGION: v.optional(required('S3_REGION'), 'us-east-1'),
		JWE_SECRET: v.pipe(
			required('JWE_SECRET'),
			v.transform((value) => Buffer.from(value, 'base64url')),
			v.check((key) => key.length === 32, 'JWE_SECRET must be 32 bytes encoded as base64url')
		),
		APP_ORIGIN: v.pipe(
			required('APP_ORIGIN'),
			v.transform((value) => value.split(',').map((entry) => entry.trim().replace(/\/+$/, ''))),
			// The origin guard and the /ws handshake compare the Origin header with these exactly.
			// A rejected entry is named by its position only: a pasted URL may carry a password.
			v.check(
				(entries) => entries.every((entry) => entry === '' || isOrigin(entry)),
				({ input }) =>
					'APP_ORIGIN must be one or more comma-separated origins such as https://market.example; ' +
					notOrigins(input)
			),
			v.transform((entries) => entries.filter(Boolean)),
			v.check(
				(origins) => origins.length > 0,
				'APP_ORIGIN must be one or more comma-separated origins'
			)
		),
		COOKIE_SECURE: bool(false),
		PUBLIC_EVALUATION_SIGNUP: bool(false),
		PUBLIC_BASE_PATH: v.pipe(
			v.optional(v.string(), ''),
			v.transform((value) => value.trim().replace(/\/+$/, '')),
			v.regex(
				/^(\/[A-Za-z0-9._~-]+)*$/,
				'PUBLIC_BASE_PATH must be empty or a path such as /karketplace'
			),
			v.check(
				(value) => value.split('/').every((part) => part !== '.' && part !== '..'),
				'PUBLIC_BASE_PATH must use literal path segments'
			)
		),
		EMAIL_SENDER: v.optional(v.picklist(['log', 'resend']), 'log'),
		RESEND_API_KEY: v.optional(v.string(), ''),
		EMAIL_FROM: v.optional(required('EMAIL_FROM'), 'Karketplace <no-reply@karketplace.local>'),
		JOBS_ENABLED: bool(true)
	}),
	v.check(
		(env) => env.EMAIL_SENDER !== 'resend' || env.RESEND_API_KEY !== '',
		'RESEND_API_KEY is required when EMAIL_SENDER=resend'
	),
	v.transform((env) => ({
		env: env.NODE_ENV,
		port: env.PORT,
		logFormat: env.LOG_FORMAT,
		trustProxy: env.TRUST_PROXY,
		databaseUrl: env.DATABASE_URL,
		valkeyUrl: env.VALKEY_URL,
		s3: {
			endpoint: env.S3_ENDPOINT,
			accessKey: env.S3_ACCESS_KEY,
			secretKey: env.S3_SECRET_KEY,
			bucket: env.S3_BUCKET,
			region: env.S3_REGION
		},
		/** 32-byte key for JWE `dir` + `A256GCM`. */
		jweSecret: new Uint8Array(env.JWE_SECRET),
		/** Allowed browser origins; the first is the public base URL (links in emails). */
		appOrigins: env.APP_ORIGIN,
		appOrigin: env.APP_ORIGIN[0]!,
		cookieSecure: env.COOKIE_SECURE,
		evaluationSignup: env.PUBLIC_EVALUATION_SIGNUP,
		/** Path prefix the app is published under, without a trailing slash; `''` for the root. */
		publicBasePath: env.PUBLIC_BASE_PATH,
		email: {
			sender: env.EMAIL_SENDER,
			resendApiKey: env.RESEND_API_KEY,
			from: env.EMAIL_FROM
		},
		/** Run the scheduled jobs in this process (each still takes a Valkey lock per run). */
		jobsEnabled: env.JOBS_ENABLED
	}))
);

export type AppConfig = Readonly<v.InferOutput<typeof ConfigSchema>>;

/** Injection token for `AppConfig`. */
export const APP_CONFIG = Symbol('APP_CONFIG');

let cached: AppConfig | undefined;

/**
 * Parse the environment. Throws with every problem listed by variable name. The messages of the
 * variables that hold or may carry secrets (`DATABASE_URL`, `VALKEY_URL`, `S3_ACCESS_KEY`,
 * `S3_SECRET_KEY`, `JWE_SECRET`, `RESEND_API_KEY`, and `APP_ORIGIN`, where a pasted URL may
 * carry a password) never contain the value; a rejected value of another setting (`LOG_FORMAT`,
 * `NODE_ENV`, ...) may be quoted.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
	if (cached && env === process.env) return cached;
	const result = v.safeParse(ConfigSchema, env);
	if (!result.success) {
		const problems = result.issues.map((issue) => {
			const key = v.getDotPath(issue);
			return key ? `${key}: ${issue.message}` : issue.message;
		});
		throw new Error(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
	}
	if (env === process.env) {
		cached = result.output;
		setPublicBasePath(result.output.publicBasePath);
	}
	return result.output;
}
