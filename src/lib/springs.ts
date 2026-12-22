import type { Transition } from "framer-motion";

/**
 * Critically damped spring (Apple damping 1.0, response ~0.35s):
 * graceful, zero distracting overshoot, naturally interruptible.
 */
export const APPLE_SPRING: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 38,
  mass: 0.9,
};

/**
 * Snappy spring for segmented control thumbs, nav pills, and micro-controls.
 */
export const APPLE_SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 40,
  mass: 0.8,
};

/**
 * Slight momentum spring for physical sheets/drawers (Apple damping ~0.82, response ~0.35s).
 */
export const APPLE_SPRING_SHEET: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 32,
  mass: 0.95,
};
