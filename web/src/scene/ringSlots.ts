/**
 * Evenly spaced base angles for the worker ring. Kept in its own module so
 * the layout maths can be tested without pulling in three.js.
 */
export function ringSlots(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i / Math.max(count, 1)) * Math.PI * 2)
}
