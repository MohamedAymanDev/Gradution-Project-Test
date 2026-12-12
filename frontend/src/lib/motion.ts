import type { Transition, Variants } from "framer-motion";

/**
 * Canonical Agentica Motion & Easing Constants (`13_Motion_and_Animation.md`).
 * Spring bounce and elastic overshoot are prohibited across Agentica.
 */

export const EASE_STANDARD = [0.2, 0, 0, 1] as const;
export const EASE_ENTER = [0, 0, 0.2, 1] as const;
export const EASE_EXIT = [0.4, 0, 1, 1] as const;

export const DURATION_INSTANT = 0.1;
export const DURATION_FAST = 0.15;
export const DURATION_NORMAL = 0.22;
export const DURATION_MODERATE = 0.3;
export const DURATION_CHART = 0.45;

export const TRANSITION_INSTANT: Transition = {
  duration: DURATION_INSTANT,
  ease: EASE_STANDARD,
};

export const TRANSITION_FAST: Transition = {
  duration: DURATION_FAST,
  ease: EASE_STANDARD,
};

export const TRANSITION_NORMAL: Transition = {
  duration: DURATION_NORMAL,
  ease: EASE_STANDARD,
};

export const TRANSITION_ENTER: Transition = {
  duration: DURATION_NORMAL,
  ease: EASE_ENTER,
};

export const TRANSITION_EXIT: Transition = {
  duration: DURATION_FAST,
  ease: EASE_EXIT,
};

export function resolveTransition(
  prefersReducedMotion: boolean | null,
  transition: Transition = TRANSITION_NORMAL,
): Transition {
  if (prefersReducedMotion) {
    return { duration: 0 };
  }
  return transition;
}

export const dialogScrimVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.18, ease: EASE_ENTER },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.14, ease: EASE_EXIT },
  },
};

export const dialogPanelVariants: Variants = {
  hidden: { opacity: 0, scale: 0.97, y: 6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: TRANSITION_ENTER,
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: 0,
    transition: { duration: 0.14, ease: EASE_EXIT },
  },
};

export const drawerSlideVariants: Variants = {
  hidden: { x: "-100%", opacity: 0.9 },
  visible: {
    x: 0,
    opacity: 1,
    transition: { duration: 0.28, ease: EASE_ENTER },
  },
  exit: {
    x: "-100%",
    opacity: 0.9,
    transition: { duration: 0.2, ease: EASE_EXIT },
  },
};

export const pageContentVariants: Variants = {
  hidden: { opacity: 0, y: 4 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: EASE_ENTER },
  },
};
