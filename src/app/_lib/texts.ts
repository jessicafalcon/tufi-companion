// The fixed lines the member's and the reviewer's screens show when a request fails (D-205).
// None of them is shown on the circle member's page.

/** After several failed reads in a row. */
export const RECONNECTING_TEXT = "Reconnecting…";
/** A tap did not reach the server. */
export const TAP_FAILED_TEXT = "That did not go through. Please try again.";
/** A step of the session failed after every retry. The reps are still in the browser. */
export const SESSION_STALLED_TEXT = "The connection dropped. Your reps are kept.";
export const SESSION_RETRY_TEXT = "Try again";
/**
 * A session is running and this screen could not pick it up: the read of the running session failed
 * or answered that there is none (D-048). Normally the screen resumes and this line is not shown.
 */
export const SESSION_ALREADY_RUNNING_TEXT = "A session is already running. It cannot be reopened from this screen yet.";

/**
 * Why the slot was proposed, when the server says `reason: 'free_and_energy'` (D-053, D-222).
 * Jessica's words. `'free'` and no reason have no words.
 */
export const SLOT_FREE_AND_ENERGY_TEXT = "Free and with energy";
/** The same words on two lines, inside the suggested slot's block in the week grid (D-222, D-236). */
export const SLOT_FREE_AND_ENERGY_LINES = ["Free and", "with energy"] as const;
/**
 * The hours of lower energy in the week grid (D-053, D-223). The legend's wording is a draft that
 * Jessica has not confirmed. The block's own label carries no clock time: a window's edges come from sleep times.
 */
export const LOW_ENERGY_LEGEND_TEXT = "Lower energy (watch, sample data)"; // the design's shorter words (D-236)
export const LOW_ENERGY_BLOCK_TEXT = "Lower energy";
/**
 * The planned slot in the week grid, the time Tufi would send the nudge (D-054, D-225). Both are drafts
 * that Jessica has not confirmed. The marker reads "Planned 08:30".
 */
export const PLANNED_LEGEND_TEXT = "Planned nudge";
export const PLANNED_BLOCK_TEXT = "Planned";
/**
 * The hours of the week's axis outside a day's own hours for exercise (D-064, D-242): the shaded block's
 * label and the legend's entry. A draft that Jessica has not confirmed.
 */
export const OFF_HOURS_TEXT = "Outside your hours";

/**
 * The nudge on the /demo page (D-054, D-226). All five are drafts that Jessica has not confirmed.
 * The message itself is the server's text, from the contract's `nudgeText`.
 */
export const NUDGE_BUTTON_TEXT = "Send the nudge";
export const NUDGE_SENT_BY_WHATSAPP_TEXT = "Sent by WhatsApp";
export const NUDGE_SHOWN_IN_APP_TEXT = "Shown in the app only";
export const NUDGE_WHATSAPP_FAILED_TEXT = "WhatsApp did not take it. Shown in the app only.";
export const NUDGE_OFF_TEXT = "The nudge is switched off.";

/**
 * Starting without accepting the slot (D-055, D-228): the button while the proposed slot is not now, and
 * the line above it when the calendar shows the member busy at this moment. The main session's words, from Jessica's.
 */
export const START_NOW_TEXT = "Start now";
export const BUSY_NOW_TEXT = "Looks like you have something on right now. If you are free after all, you can still do your exercises.";

/** The nudge was refused because the member's slot is not now (D-055, D-229). The main session's words, from Jessica's "yes refuse". */
export const nudgeNotFreeText = (memberFirstName: string): string => `Not sent: ${memberFirstName} is not free right now.`;

/** The label over the session's reference animation (D-071). Approved by Jessica (D-072). */
export const REFERENCE_LABEL = "How to do it";
