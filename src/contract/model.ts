// Facts in, text out, for each model call. See docs/contract.md, section 9.
import { z } from 'zod';
import { Ache } from './common';

export const ModelTask = z.enum(['slot_sentence', 'day_comparison']);
export type ModelTask = z.infer<typeof ModelTask>;

export const ModelProvider = z.enum(['anthropic', 'bedrock', 'recorded']);
export type ModelProvider = z.infer<typeof ModelProvider>;

export const SlotFacts = z.object({
  memberFirstName: z.string(),
  /** reportedDayLabel is a word such as 'Wednesday' or 'today'. */
  aches: z.array(z.object({ ache: Ache, reportedDayLabel: z.string() })),
  /** For example 'this morning at 10:00'. */
  skippedSlotLabel: z.string().nullable(),
  /** For example 'now', or '16:10'. */
  proposedSlotLabel: z.string(),
  exerciseCount: z.number().int().positive(),
  minutes: z.number().int().positive(),
  validated: z.boolean(),
  /** Only when the slot's reason is 'free_and_energy'. No sleep time or number is ever a fact (D-053). */
  energy: z.literal(true).optional(),
});
export type SlotFacts = z.infer<typeof SlotFacts>;

export const SlotOutput = z.object({ text: z.string().min(1).max(240) });

export const ComparisonFacts = z.object({
  today: z.object({
    detected: z.number().int(),
    metForm: z.number().int(),
    target: z.number().int(),
    berries: z.number().int(),
    circleJoined: z.boolean(),
  }),
  earlierDays: z.array(
    z.object({
      dayLabel: z.string(),
      detected: z.number().int(),
      metForm: z.number().int(),
      target: z.number().int(),
      isSample: z.boolean(),
    }),
  ),
});
export type ComparisonFacts = z.infer<typeof ComparisonFacts>;

export const ComparisonOutput = z
  .object({ sentences: z.tuple([z.string().min(1), z.string().min(1)]) })
  .refine((o) => o.sentences.join(' ').length <= 280, 'at most 280 characters in all');

export const factsByTask = { slot_sentence: SlotFacts, day_comparison: ComparisonFacts } as const;
export type FactsFor<T extends ModelTask> = z.infer<(typeof factsByTask)[T]>;

/** A model call that takes longer than this is replaced by the template. */
export const MODEL_TIMEOUT_MS = 2000;

/** Capitalised words a sentence may contain besides the member's first name and day labels from the facts. */
export const ALLOWED_NAMES = ['Tufi', 'Mo', 'Alan'] as const;

/** Words Tufi's sentences never use. A sentence containing one is rejected and the template is shown. */
export const BLOCKED_WORDS = [
  'diagnosis',
  'diagnose',
  'injury',
  'injured',
  'heal',
  'healing',
  'cure',
  'treat',
  'treatment',
  'disease',
  'condition',
] as const;
