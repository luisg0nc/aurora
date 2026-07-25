const RAMP_SECONDS = 4
const MAX_TINT = 0.85

/**
 * How far the world should recede after N seconds without a server.
 * Stops short of fully gray so the cluster stays legible: a lost
 * connection should read as the cluster going quiet, not as an error.
 */
export function connectionTint(secondsOffline: number): number {
  if (secondsOffline <= 0) return 0
  return Math.min(secondsOffline / RAMP_SECONDS, 1) * MAX_TINT
}
