// Errors a person can read. No model or browser code here, so it is tested on its own.

/**
 * The model library rejects with whatever it has: an Error, a string, or the browser's load
 * Event, which prints as "[object Event]". This always gives an Error with a plain sentence.
 */
export function loadError(what: string, cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const error = new Error(`The ${what} could not be loaded.${detail ? ` (${detail})` : ''} Check the connection and try again.`);
  (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

/** Whatever a frame threw, as an Error. */
export function frameError(cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const error = new Error(`The camera scorer stopped: reading the picture failed several times in a row.${detail ? ` (${detail})` : ''}`);
  (error as Error & { cause?: unknown }).cause = cause;
  return error;
}
