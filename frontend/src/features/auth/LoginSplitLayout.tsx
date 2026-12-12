import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface LoginSplitLayoutProps {
  readonly skipLink?: ReactNode;
  readonly brandContent: ReactNode;
  readonly heroVisual?: ReactNode;
  readonly children: ReactNode;
  readonly backgroundImageSrc?: string;
}

const DEFAULT_LOGIN_BACKGROUND_SRC = "/assets/backgrounds/login-bg.jpg";

/**
 * Tier 4 Responsive Authentication Split Layout (`16_Component_Inventory.md` &
 * `DECISIONS.md` §9 Hybrid 2.5D Visual Architecture).
 *
 * - `>= 1024px` (`lg:`): Full-bleed `login-bg.jpg` backdrop (`object-cover
 *   object-center`, zero dark wash, zero straight vertical border) paired with
 *   a live transparent WebGL synaptic pulse overlay aligned 1:1 over the
 *   neural brain silhouette (`7/12` brand zone, `5/12` form workspace).
 * - `< 1024px`: Dedicated vertical composition with a compact Midnight Navy
 *   masthead above a solid Ivory Cream (`bg-surface-app`) form surface; neither
 *   the desktop split image nor the WebGL pulse layer mounts on small viewports.
 * - Background load failures fall back silently to solid token surfaces
 *   (`bg-navy-900` left / `bg-surface-app` right) with zero layout shift.
 */
export function LoginSplitLayout({
  skipLink,
  brandContent,
  heroVisual,
  children,
  backgroundImageSrc = DEFAULT_LOGIN_BACKGROUND_SRC,
}: LoginSplitLayoutProps) {
  const [bgFailed, setBgFailed] = useState(false);

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-hidden bg-surface-app font-sans text-fg-primary lg:grid lg:grid-cols-12 lg:bg-navy-900">
      {skipLink}

      {!bgFailed && backgroundImageSrc ? (
        <img
          src={backgroundImageSrc}
          alt=""
          aria-hidden="true"
          onError={() => setBgFailed(true)}
          className="pointer-events-none absolute inset-0 z-0 hidden h-full w-full object-cover object-center select-none lg:block"
        />
      ) : null}

      {heroVisual && !bgFailed ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 hidden mix-blend-screen lg:block"
        >
          {heroVisual}
        </div>
      ) : null}

      <header className="relative z-10 border-b border-border-token-dark bg-navy-900 px-5 py-5 text-fg-inverse sm:px-8 sm:py-6 lg:col-span-7 lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:border-b-0 lg:bg-transparent lg:px-10 lg:py-10 xl:px-14 xl:py-12">
        <div className="relative z-10 flex h-full flex-col justify-between gap-6">
          {brandContent}
        </div>
      </header>

      <div
        className={cn(
          "relative z-10 flex flex-1 flex-col bg-surface-app lg:col-span-5 lg:min-h-screen",
          bgFailed ? "lg:bg-surface-app" : "lg:bg-transparent",
        )}
      >
        {children}
      </div>
    </div>
  );
}