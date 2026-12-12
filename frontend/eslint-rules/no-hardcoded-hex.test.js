import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { describe, it } from "vitest";
import { noHardcodedHexRule } from "./no-hardcoded-hex.js";

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
    parser: tseslint.parser,
    parserOptions: {
      ecmaFeatures: {
        jsx: true,
      },
    },
  },
});

ruleTester.run("agentica/no-hardcoded-hex", noHardcodedHexRule, {
  valid: [
    {
      name: "allows invoice number with hash in prose",
      code: `export const msg: string = "Invoice #1234";`,
    },
    {
      name: "allows issue tracker reference in prose",
      code: `export const note = "see issue #404";`,
    },
    {
      name: "allows prefixed identifier with hash",
      code: `export const refId = "INV-#2026";`,
    },
    {
      name: "allows #add inside prose copy",
      code: `export function HelpText() { return <p title="Use #add inside prose">Click #add to append a row</p>; }`,
    },
    {
      name: "allows URL fragment anchor on JSX href",
      code: `export function SkipLink() { return <a href="#main-content">Skip to content</a>; }`,
    },
    {
      name: "allows short URL fragment anchor even if letters are a-f",
      code: `export function FaqLink() { return <a href="#cab">Section</a>; }`,
    },
    {
      name: "allows tokenized Tailwind classes and CSS custom properties",
      code: `export function Card() { return <div className="bg-surface-card text-fg-primary border-border-token-subtle" style={{ color: "var(--ag-color-text-primary)" }}>OK</div>; }`,
    },
    {
      name: "allows template literal with prose issue/invoice numbers",
      code: "export const summary = (id: number) => `Invoice #1234 (${id}) — see issue #404`;",
    },
  ],
  invalid: [
    {
      name: "flags standalone 6-digit hex color string",
      code: `export const brandNavy: string = "#0B1F44";`,
      errors: [{ messageId: "noHardcodedHex", data: { match: "#0B1F44" } }],
    },
    {
      name: "flags standalone 3-digit hex color string",
      code: `export const white = "#fff";`,
      errors: [{ messageId: "noHardcodedHex", data: { match: "#fff" } }],
    },
    {
      name: "flags Tailwind arbitrary bg-[#...] class",
      code: `export function Box() { return <div className="p-4 bg-[#0B1F44]">Box</div>; }`,
      errors: [{ messageId: "noHardcodedHex", data: { match: "#0B1F44" } }],
    },
    {
      name: "flags Tailwind arbitrary text-[#...] and border-[#...] in template literal",
      code: "export const cls = (active: boolean) => `px-2 text-[#D4AF7A] ${active ? 'border-[#0B1F44]' : ''}`;",
      errors: [
        { messageId: "noHardcodedHex", data: { match: "#D4AF7A" } },
        { messageId: "noHardcodedHex", data: { match: "#0B1F44" } },
      ],
    },
    {
      name: "flags style object property color value and compound border shorthand",
      code: `export function Styled() { return <div style={{ color: "#D4AF7A", border: "1px solid #0B1F44" }} />; }`,
      errors: [
        { messageId: "noHardcodedHex", data: { match: "#D4AF7A" } },
        { messageId: "noHardcodedHex", data: { match: "#0B1F44" } },
      ],
    },
    {
      name: "flags plain TS style/color object literal",
      code: `export const chartStyle = { color: "#D4AF7A" };`,
      errors: [{ messageId: "noHardcodedHex", data: { match: "#D4AF7A" } }],
    },
    {
      name: "flags SVG fill, stroke, and stopColor JSX attributes",
      code: `export function Icon() { return <svg fill="#0B1F44" stroke="#D4AF7A"><stop stopColor="#fff" /></svg>; }`,
      errors: [
        { messageId: "noHardcodedHex", data: { match: "#0B1F44" } },
        { messageId: "noHardcodedHex", data: { match: "#D4AF7A" } },
        { messageId: "noHardcodedHex", data: { match: "#fff" } },
      ],
    },
  ],
});
