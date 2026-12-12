/**
 * Canonical unmapped layout.* and icon.* Design System tokens.
 * Sources:
 * - exports/design-tokens.json (layout.*)
 * - 07_Iconography_System.md §2 (icon.*)
 */

export const LAYOUT_TOKENS = {
  sidebarCompactWidth: "240px",
  headerTabletHeight: "60px",
  headerMobileHeight: "56px",
  containerMaxWidth: "1440px",
  controlHeightSm: "32px",
  controlHeightMd: "40px",
  controlHeightLg: "44px",
} as const;

export type LayoutTokenKey = keyof typeof LAYOUT_TOKENS;

export const ICON_TOKENS = {
  xs: "14px",
  sm: "16px",
  md: "20px",
  lg: "24px",
  xl: {
    min: "32px",
    max: "40px",
  },
} as const;

export const ICON_SIZE_PX = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
  xlMin: 32,
  xlMax: 40,
} as const;

export const ICON_STROKE_WIDTH = {
  default: 1.75,
  large: 1.5,
} as const;

export type IconSizeKey = "xs" | "sm" | "md" | "lg" | "xl";
