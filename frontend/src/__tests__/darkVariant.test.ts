// Vitest stubs CSS imports, so read the file; the app's tsconfig has no Node types.
// @ts-expect-error node built-in
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css: string = readFileSync("src/style.css", "utf-8");

describe("Tailwind dark: variant", () => {
  it("follows the app's .dark class, not the operating system", () => {
    expect(css).toContain("@custom-variant dark (&:where(.dark, .dark *));");
  });
});
