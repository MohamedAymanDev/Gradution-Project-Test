import { describe, expect, it } from "vitest";
import tokens from "@/design/design-tokens.snapshot.json";
import { LAYOUT_TOKENS } from "@/lib/layoutTokens";

// The snapshot is a copy of exports/design-tokens.json (Design System pack
// v1.2.3). Values are DTCG leaves like { "$value": "240px" }; LAYOUT_TOKENS
// stores the same "<n>px" strings, so they are compared without conversion.
const layout = tokens.layout as unknown as Record<
  string,
  { readonly $value?: unknown } | undefined
>;

describe("layoutTokens.ts parity with the design-tokens snapshot", () => {
  const entries = Object.entries(LAYOUT_TOKENS);

  it("exports at least one layout token to compare", () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  for (const [key, value] of entries) {
    it(`layout.${key} matches the snapshot`, () => {
      const leaf = layout[key];
      expect(leaf, `layout.${key} is missing from the snapshot`).toBeDefined();
      expect(value).toBe(leaf?.$value);
    });
  }
});
