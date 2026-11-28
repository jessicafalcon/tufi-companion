// The circle member's page is opened from a link by someone who is not a member. Its head carries a
// neutral title and no description, so a link preview says nothing about what the app is for.
// This reads the metadata the page and the root layout export (the layout exports `rootMetadata` as it
// is; it is read from its own module because the layout loads next/font, D-232); what the server renders
// from them is checked in a browser-less run of src/app/_checks/fix-circle-head.mjs.
import { describe, expect, it } from "vitest";
import { rootMetadata as root } from "../../rootMetadata";
import { metadata as circle } from "./page";

describe("circle member's page, head", () => {
  it("has the neutral title and removes the description it would inherit", () => {
    // Next.js merges the segments' metadata key by key, the page last: these two keys replace the root's.
    const merged = { ...root, ...circle };
    expect(merged.title).toBe("Invitation");
    expect(merged.description).toBeNull();
    // The root layout does have a description to remove, so `null` is doing something.
    expect(root.description).toBeTruthy();
  });

  it("carries nothing else: no Open Graph, Twitter, app name, manifest, icons or keywords, from the page or the root", () => {
    expect(Object.keys(circle).sort()).toEqual(["description", "title"]);
    expect(Object.keys(root).sort()).toEqual(["description", "title"]);
  });
});
