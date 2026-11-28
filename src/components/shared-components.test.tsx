// Task 2.1: every screen uses the same components, and styling values live in one file.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, Card, SampleDataLabel, TufiSays } from "./index";

const src = fileURLToPath(new URL("..", import.meta.url));

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "api" && dir.endsWith("app") ? [] : files(path, ext);
    return ext.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const screenFiles = files(join(src, "app"), /\.tsx$/);
const componentFiles = files(join(src, "components"), /\.tsx$/);
// A JSX tag in lower case, such as <div>. A type argument such as useState<string> follows a name and is skipped.
const rawTag = /(?<![A-Za-z0-9_)\]])<([a-z][a-z0-9]*)\b/g;

describe("screens are built from the shared components", () => {
  it("finds the screens", () => {
    expect(screenFiles.length).toBeGreaterThan(0);
  });

  for (const file of screenFiles) {
    const name = relative(src, file);
    const text = readFileSync(file, "utf8");

    it(`${name} has no styling of its own`, () => {
      expect(text).not.toMatch(/className\s*=/);
      expect(text).not.toMatch(/\bstyle\s*=/);
    });

    it(`${name} renders only shared components`, () => {
      const tags = [...text.matchAll(rawTag)].map((m) => m[1]).filter((tag) => tag !== "html" && tag !== "body");
      expect(tags).toEqual([]);
    });
  }
});

describe("styling values live in src/app/tokens.css", () => {
  for (const file of componentFiles) {
    it(`${relative(src, file)} names no colour or size of its own`, () => {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text).not.toMatch(/\brgb\(|\bhsl\(/);
      expect(text).not.toMatch(/-\[[^\]]+\]/); // Tailwind arbitrary values such as w-[320px]
      expect(text).not.toMatch(/\bstyle\s*=/);
    });
  }
});

describe("the components render", () => {
  it("a card with a label, a sentence and a button", () => {
    const html = renderToStaticMarkup(
      <Card title="From your Mo history" label={<SampleDataLabel />}>
        <TufiSays>You are free now.</TufiSays>
        <Button testId="accept">Accept</Button>
      </Card>,
    );
    expect(html).toContain("From your Mo history");
    expect(html).toContain("sample data");
    expect(html).toContain("You are free now.");
    expect(html).toContain('data-testid="accept"');
  });
});
