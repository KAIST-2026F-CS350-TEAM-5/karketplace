/**
 * Compile-time agreement checks; this module emits no runtime code that anything imports.
 * A failing check is a type error in `pnpm --filter @karketplace/contracts build`.
 */
import type { SERVER_EVENT_TYPES, ServerEventType } from './events.ts';

type Assert<T extends true> = T;
type Never<T> = [T] extends [never] ? true : false;

/** Every event type of `ServerEventSchema` is listed in `SERVER_EVENT_TYPES`. */
export type EventTypesListed = Assert<
	Never<Exclude<ServerEventType, (typeof SERVER_EVENT_TYPES)[number]>>
>;
