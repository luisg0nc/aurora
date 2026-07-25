export { BG, HUES, IVORY, LINK_GRAY, MUTED, PANEL, RED, hueFor } from '../../shared/palette.js'

export const FOG_NEAR = 9
export const FOG_FAR = 22

/** Ring geometry, matching luisg.me Cluster3D. */
export const RING_RADIUS = 2.5
export const ORBIT_RATE = 0.155
export const RIG_SPIN_RATE = 0.05

export const REDUCED_MOTION =
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Time-based easing: same feel at 60fps, still converges when throttled. */
export function easeFactor(k: number, rawDt: number): number {
  return Math.min(k * Math.min(rawDt * 60, 12), 0.7)
}

export const clamp01 = (a: number): number => Math.min(Math.max(a, 0), 1)
export const smooth = (a: number): number => a * a * (3 - 2 * a)
