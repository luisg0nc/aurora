// Records every showcase clip to a GIF for the README.
//
// Launches a headless browser, walks the clip registry, steps each clip one
// deterministic frame at a time and screenshots it, then hands the frames to
// ffmpeg. Nothing here touches the real cluster: the showcase drives the
// scene from a synthetic snapshot.
//
//   node scripts/capture.mjs [clipId ...]

import { spawn, spawnSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'docs/media')
const TMP = join(ROOT, '.capture-frames')
const BROWSER = process.env.AURORA_BROWSER ?? '/usr/bin/brave'
const PORT = 9455
const ORIGIN = process.env.AURORA_ORIGIN ?? 'http://127.0.0.1:5173'
// above the 620px threshold where the renderer drops antialiasing
const WIDTH = 900
const HEIGHT = 640
const FPS = 30
/** GIFs play at a third of capture rate; 10fps keeps them small and readable. */
const GIF_FPS = 10

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function launch() {
  return spawn(
    BROWSER,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${join(TMP, 'profile')}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--use-gl=swiftshader',
      '--enable-unsafe-swiftshader',
      `--window-size=${WIDTH},${HEIGHT}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    await wait(500)
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      const page = list.find((t) => t.type === 'page')
      if (page !== undefined) return page.webSocketDebuggerUrl
    } catch {
      /* not up yet */
    }
  }
  throw new Error('browser never exposed a debugging endpoint')
}

/** Minimal CDP client: one socket, promise per command. */
function client(ws) {
  let id = 0
  const pending = new Map()
  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw))
    const resolve = pending.get(msg.id)
    if (resolve === undefined) return
    pending.delete(msg.id)
    resolve(msg.result ?? {})
  })
  return (method, params = {}) =>
    new Promise((resolve) => {
      const myId = ++id
      pending.set(myId, resolve)
      ws.send(JSON.stringify({ id: myId, method, params }))
    })
}

const evaluate = async (send, expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  return r?.result?.value
}

async function openClip(send, id) {
  await send('Page.navigate', { url: `${ORIGIN}/showcase.html?clip=${id}` })
  for (let i = 0; i < 120; i++) {
    await wait(250)
    const meta = await evaluate(send, 'window.__showcase ? JSON.stringify(window.__showcase) : null')
    if (meta) return JSON.parse(meta)
  }
  throw new Error(`clip ${id} never became ready`)
}

async function main() {
  await mkdir(OUT, { recursive: true })
  await rm(TMP, { recursive: true, force: true })
  await mkdir(TMP, { recursive: true })

  const proc = launch()
  const ws = new WebSocket(await connect())
  await new Promise((r) => ws.once('open', r))
  const send = client(ws)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 2,
    mobile: false,
  })

  // discover the registry from the page itself, so the script never drifts
  await send('Page.navigate', { url: `${ORIGIN}/showcase.html` })
  let registry = null
  for (let i = 0; i < 120 && registry === null; i++) {
    await wait(250)
    const raw = await evaluate(send, 'window.__clips ? JSON.stringify(window.__clips) : null')
    if (raw) registry = JSON.parse(raw)
  }
  if (registry === null) throw new Error('showcase page never exposed its clip registry')

  const only = process.argv.slice(2)
  const clips = only.length > 0 ? registry.filter((c) => only.includes(c.id)) : registry
  console.log(`capturing ${clips.length} clip(s) at ${WIDTH}x${HEIGHT}\n`)

  const made = []
  for (const [n, clip] of clips.entries()) {
    const meta = await openClip(send, clip.id)
    const dir = join(TMP, clip.id)
    await mkdir(dir, { recursive: true })

    process.stdout.write(`[${n + 1}/${clips.length}] ${clip.id} (${meta.frames} frames) `)
    for (let f = 0; f < meta.frames; f++) {
      await evaluate(send, 'window.__showcase.tick()')
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
      await writeFile(join(dir, `${String(f).padStart(4, '0')}.png`), Buffer.from(shot.data, 'base64'))
      if (f % 30 === 0) process.stdout.write('.')
    }

    const gif = join(OUT, `${clip.id}.gif`)
    // a dark scene with a few saturated cubes dithers badly under bayer;
    // a full-stats palette with error diffusion keeps the charcoal clean
    const filter =
      `fps=${GIF_FPS},scale=720:-1:flags=lanczos,` +
      `split[a][b];[a]palettegen=max_colors=224:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`
    const res = spawnSync(
      'ffmpeg',
      ['-y', '-framerate', String(FPS), '-i', join(dir, '%04d.png'), '-vf', filter, '-loop', '0', gif],
      { stdio: 'ignore' },
    )
    if (res.status !== 0) throw new Error(`ffmpeg failed for ${clip.id}`)
    made.push({ id: clip.id, title: meta.title, gif })
    console.log(' ok')
  }

  ws.close()
  proc.kill()
  await rm(TMP, { recursive: true, force: true })

  await writeFile(join(OUT, 'clips.json'), JSON.stringify(made.map(({ id, title }) => ({ id, title })), null, 2) + '\n')
  console.log(`\nwrote ${made.length} gif(s) to docs/media`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
