// Shared building blocks of the contract. See docs/contract.md.
import { z } from 'zod';

/** A date in Europe/Paris, as YYYY-MM-DD. */
export const Day = z.iso.date();
export type Day = z.infer<typeof Day>;

/** An ISO 8601 time in UTC. */
export const Instant = z.iso.datetime();
export type Instant = z.infer<typeof Instant>;

export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

export const TIMEZONE = 'Europe/Paris';

export const Ache = z.enum(['neck', 'shoulder']);
export type Ache = z.infer<typeof Ache>;

export const Role = z.enum(['member', 'circle', 'reviewer']);
export type Role = z.infer<typeof Role>;

/** A sentence shown as Tufi's words: written by a model, or by the template fallback. */
export const Sentence = z.object({
  text: z.string().min(1),
  source: z.enum(['model', 'template']),
  callId: Id.nullable(),
});
export type Sentence = z.infer<typeof Sentence>;

/** Every API error has this shape. 401, 404, 409 (invalid transition; not_free_now for the nudge, D-055), 422 (invalid body). */
export const ApiError = z.object({
  error: z.object({
    code: z.enum(['not_signed_in', 'not_found', 'invalid_transition', 'invalid_body', 'refused', 'server_error', 'not_free_now']),
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** Passed into every rule. Rules never read the time themselves. */
export type Clock = { now(): Instant };
