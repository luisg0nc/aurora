// Colours, carried over from luisg.me global.css. Nothing in Aurora picks
// a colour that is not in this file.

export const BG = 0x211f1e
export const PANEL = 0x292625
export const IVORY = 0xf2efe9
export const MUTED = 0x9b948b
export const LINK_GRAY = 0x4a4542
export const RED = 0xff4b3a

/** Taxonomy hues, in the order global.css declares them. */
export const HUES = [0xff4b3a, 0xff9640, 0xefc43a, 0x4ecb71, 0x2fbf9a, 0x35c5de, 0x5b83ff, 0xa06bff] as const

/** Stable FNV-1a hash so a namespace always lands on the same hue. */
export function hueFor(namespace: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < namespace.length; i++) {
    h ^= namespace.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return HUES[h % HUES.length]!
}
