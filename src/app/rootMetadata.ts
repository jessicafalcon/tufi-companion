import type { Metadata } from "next";

/**
 * The root layout's metadata. In a module of its own so a unit test can read it without loading the
 * layout, which loads next/font (D-232): next/font works only under the Next.js compiler.
 */
export const rootMetadata: Metadata = {
  title: "Tufi",
  description: "A short routine, someone from your circle, and proof it was done properly.",
};
