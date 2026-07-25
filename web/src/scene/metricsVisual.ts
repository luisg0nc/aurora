/**
 * How load becomes motion.
 *
 * One rule, applied to nodes and pods alike, so the cluster reads without a
 * legend: **CPU is how fast a thing moves, memory is how much space it
 * takes**. A busy node breathes quickly; a full one is filled to the rim. A
 * busy pod tumbles; a fat one is visibly bigger than its neighbours.
 */

const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1)

/** Pod memory spans three orders of magnitude, so the ramp has to be log. */
const MEM_FLOOR = 8 * 1024 ** 2
const MEM_CEIL = 1024 ** 3
const POD_SCALE_MIN = 0.72
const POD_SCALE_MAX = 1.6

/** Most pods idle near zero and a few spike; log again. */
const CPU_FLOOR = 1
const CPU_CEIL = 500
const POD_SPIN_MIN = 0.45
const POD_SPIN_MAX = 3.2

const logRamp = (value: number, floor: number, ceil: number): number => {
  if (!Number.isFinite(value) || value <= floor) return 0
  return clamp01(Math.log(value / floor) / Math.log(ceil / floor))
}

/** Cube size from working set: a memory-hungry pod is physically larger. */
export function podScaleFromMemory(bytes: number): number {
  return POD_SCALE_MIN + logRamp(bytes, MEM_FLOOR, MEM_CEIL) * (POD_SCALE_MAX - POD_SCALE_MIN)
}

/** Tumble rate from CPU: a busy pod visibly works. */
export function podSpinFromCpu(millis: number): number {
  return POD_SPIN_MIN + logRamp(millis, CPU_FLOOR, CPU_CEIL) * (POD_SPIN_MAX - POD_SPIN_MIN)
}

/** Node metrics already arrive as a share of allocatable; just bound them. */
export function shareOfAllocatable(percent: number): number {
  return clamp01(percent / 100)
}

/**
 * How far the node's inner hex reaches toward the rim, 0 to 1. Linear,
 * because the prism is a vessel and it simply fills.
 */
export function nodeFillFromMemory(percent: number): number {
  return shareOfAllocatable(percent)
}

/** Breathing frequency in Hz, from the node's share of allocatable CPU. */
export function nodeBreathFromCpu(percent: number): number {
  return 0.3 + clamp01(percent / 100) * 0.9
}
