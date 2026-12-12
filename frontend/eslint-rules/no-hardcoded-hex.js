/**
 * Custom ESLint rule: `agentica/no-hardcoded-hex`
 *
 * Flags a string or template literal ONLY when:
 * (a) The entire trimmed string is a hex color (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`), OR
 * (b) A hex color appears in a CSS/visual context:
 *     - Tailwind arbitrary bracket values (`bg-[#...]`, `text-[#...]`, `border-[#...]`, etc.)
 *     - Inside a JSX `style={{ ... }}` attribute or a CSS visual object property
 *     - Inside a JSX visual color prop (`color`, `fill`, `stroke`, `stopColor`, `floodColor`, `lightingColor`)
 *
 * Does NOT flag prose issue/invoice identifiers (`"Invoice #1234"`, `"see issue #404"`,
 * `"INV-#2026"`, `"#add"` inside prose) or URL fragment anchors (`href="#main-content"`).
 */

const EXACT_HEX_COLOR_RE =
  /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;

const TAILWIND_ARBITRARY_HEX_RE =
  /\[[^\]]*(#[0-9A-Fa-f]{3,8})(?![0-9A-Za-z_])[^\]]*\]/;

const EMBEDDED_HEX_COLOR_RE =
  /(?:^|[^0-9A-Za-z_])(#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8}))(?![0-9A-Za-z_])/;

const VISUAL_JSX_PROPS = new Set([
  "color",
  "fill",
  "stroke",
  "stopColor",
  "floodColor",
  "lightingColor",
]);

const URL_FRAGMENT_JSX_PROPS = new Set(["href", "to"]);

const VISUAL_STYLE_OBJECT_KEYS = new Set([
  "color",
  "background",
  "backgroundColor",
  "border",
  "borderTop",
  "borderRight",
  "borderBottom",
  "borderLeft",
  "borderInline",
  "borderBlock",
  "borderColor",
  "borderTopColor",
  "borderRightColor",
  "borderBottomColor",
  "borderLeftColor",
  "borderInlineStartColor",
  "borderInlineEndColor",
  "outline",
  "outlineColor",
  "boxShadow",
  "textShadow",
  "fill",
  "stroke",
  "stopColor",
  "floodColor",
  "lightingColor",
  "caretColor",
  "accentColor",
  "textDecorationColor",
  "columnRuleColor",
]);

function getPropertyKeyName(propNode) {
  if (!propNode || propNode.type !== "Property" || propNode.computed) {
    return null;
  }
  if (propNode.key.type === "Identifier") {
    return propNode.key.name;
  }
  if (propNode.key.type === "Literal" && typeof propNode.key.value === "string") {
    return propNode.key.value;
  }
  return null;
}

function getJsxAttributeName(attrNode) {
  if (!attrNode || attrNode.type !== "JSXAttribute" || !attrNode.name) {
    return null;
  }
  if (attrNode.name.type === "JSXIdentifier") {
    return attrNode.name.name;
  }
  return null;
}

function analyzeAncestors(node) {
  let current = node.parent;
  let inVisualContext = false;
  let inUrlFragmentProp = false;

  while (current) {
    if (current.type === "JSXAttribute") {
      const attrName = getJsxAttributeName(current);
      if (attrName === "style" || (attrName && VISUAL_JSX_PROPS.has(attrName))) {
        inVisualContext = true;
      }
      if (attrName && URL_FRAGMENT_JSX_PROPS.has(attrName)) {
        inUrlFragmentProp = true;
      }
    } else if (current.type === "Property") {
      const keyName = getPropertyKeyName(current);
      if (keyName === "style" || (keyName && VISUAL_STYLE_OBJECT_KEYS.has(keyName))) {
        inVisualContext = true;
      }
    }
    current = current.parent;
  }

  return { inVisualContext, inUrlFragmentProp };
}

function extractInvalidHex(text, { allowExactStandalone, inVisualContext, inUrlFragmentProp }) {
  if (typeof text !== "string" || text.length === 0) {
    return null;
  }

  // (b.1) Tailwind arbitrary value context: `bg-[#0B1F44]`, `text-[#D4AF7A]`, `border-[#0B1F44]`
  const arbitraryMatch = text.match(TAILWIND_ARBITRARY_HEX_RE);
  if (arbitraryMatch) {
    const innerHex = arbitraryMatch[1];
    if (EXACT_HEX_COLOR_RE.test(innerHex)) {
      return innerHex;
    }
  }

  // (b.2) CSS/visual AST context (`style={{ ... }}`, `fill=...`, `{ color: ... }`, `{ border: "1px solid #..." }`)
  if (inVisualContext) {
    const embeddedMatch = text.match(EMBEDDED_HEX_COLOR_RE);
    if (embeddedMatch) {
      return embeddedMatch[1];
    }
  }

  // (a) Entire trimmed string is a standalone hex color (excluding `href="#..."` URL anchors)
  if (allowExactStandalone && !inUrlFragmentProp) {
    const trimmed = text.trim();
    if (EXACT_HEX_COLOR_RE.test(trimmed)) {
      return trimmed;
    }
  }

  return null;
}

export const noHardcodedHexRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow hardcoded hexadecimal color values in TypeScript/TSX source files; consume Agentica --ag-* CSS variables or mapped semantic Tailwind utilities instead.",
    },
    schema: [],
    messages: {
      noHardcodedHex:
        "Hardcoded hex color '{{match}}' is prohibited in feature/source code. Use Agentica '--ag-*' CSS variables or mapped semantic Tailwind theme utilities instead.",
    },
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value !== "string") {
          return;
        }
        const ctx = analyzeAncestors(node);
        const found = extractInvalidHex(node.value, {
          allowExactStandalone: true,
          ...ctx,
        });
        if (found) {
          context.report({
            node,
            messageId: "noHardcodedHex",
            data: { match: found },
          });
        }
      },
      TemplateLiteral(node) {
        const ctx = analyzeAncestors(node);
        const isSingleQuasi = node.expressions.length === 0;
        for (const quasi of node.quasis) {
          const raw = quasi.value?.cooked ?? quasi.value?.raw ?? "";
          const found = extractInvalidHex(raw, {
            allowExactStandalone: isSingleQuasi,
            ...ctx,
          });
          if (found) {
            context.report({
              node: quasi,
              messageId: "noHardcodedHex",
              data: { match: found },
            });
          }
        }
      },
    };
  },
};

export default noHardcodedHexRule;
