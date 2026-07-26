import './panel.css'
import type { Picked } from '../scene/picking.js'
import type { ClusterState } from '../state/cluster.js'
import { hueFor } from '../theme.js'
import { formatAge, formatBytes, formatCpu } from './format.js'

const GREEN = '#4ecb71'
const AMBER = '#ffb020'
const RED = '#ff4b3a'

const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

const row = (label: string, value: string): string =>
  `<div class="panel__row"><span>${label}</span><span>${value}</span></div>`

const bar = (percent: number): string =>
  `<div class="panel__bar${percent > 85 ? ' panel__bar--hot' : ''}"><i style="width:${Math.min(percent, 100)}%"></i></div>`

const dot = (color: string): string => `<span class="panel__dot" style="background:${color}"></span>`

/** The one piece of UI. Charcoal glass, mono type, no buttons. */
export class InfoPanel {
  readonly #state: ClusterState
  readonly #el: HTMLDivElement
  readonly #leader: HTMLDivElement
  #picked: Picked | null = null
  #anchorX = 0
  #anchorY = 0

  constructor(state: ClusterState) {
    this.#state = state

    this.#el = document.createElement('div')
    this.#el.className = 'panel'
    this.#el.dataset['open'] = 'false'

    this.#leader = document.createElement('div')
    this.#leader.className = 'panel__leader'
    this.#leader.dataset['open'] = 'false'

    document.body.append(this.#leader, this.#el)
  }

  show(picked: Picked): void {
    this.#picked = picked
    this.#el.dataset['open'] = 'true'
    this.#leader.dataset['open'] = 'true'
    this.refresh()
  }

  hide(): void {
    this.#picked = null
    this.#el.dataset['open'] = 'false'
    this.#leader.dataset['open'] = 'false'
  }

  /** Anchor the panel beside the object's projected screen position. */
  track(screenX: number, screenY: number): void {
    this.#anchorX = screenX
    this.#anchorY = screenY
    if (this.#picked === null) return

    const width = this.#el.offsetWidth || 280
    const height = this.#el.offsetHeight || 200
    // flip to the other side when the object drifts toward the right edge
    const flip = screenX > innerWidth * 0.55
    const gap = 130
    const rawLeft = flip ? screenX - gap - width : screenX + gap
    const left = Math.min(Math.max(rawLeft, 16), innerWidth - width - 16)
    const top = Math.min(Math.max(screenY - height / 2, 16), innerHeight - height - 16)

    this.#el.style.left = `${left}px`
    this.#el.style.top = `${top}px`

    const edgeX = flip ? left + width : left
    const edgeY = top + height / 2
    const dx = screenX - edgeX
    const dy = screenY - edgeY
    this.#leader.style.left = `${edgeX}px`
    this.#leader.style.top = `${edgeY}px`
    this.#leader.style.width = `${Math.hypot(dx, dy)}px`
    this.#leader.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`
  }

  refresh(): void {
    const picked = this.#picked
    if (picked === null) return
    const html = picked.kind === 'pod' ? this.#pod(picked.uid) : this.#node(picked)
    if (html === '') {
      this.hide()
      return
    }
    this.#el.innerHTML = html
    this.track(this.#anchorX, this.#anchorY)
  }

  #node(picked: Extract<Picked, { kind: 'core' | 'node' }>): string {
    const name =
      picked.kind === 'core'
        ? [...this.#state.nodes.values()].find((n) => n.role === 'control-plane')?.name
        : picked.name
    const view = name === undefined ? undefined : this.#state.nodes.get(name)
    if (view === undefined) return ''

    const m = this.#state.metrics.nodes[view.name]
    const pods = this.#state.podsOn(view.name).length
    const status = !view.ready ? 'NotReady' : view.schedulable ? 'Ready' : 'Ready,Cordoned'
    const color = !view.ready ? RED : view.pressure.length > 0 ? AMBER : GREEN

    return [
      `<div class="panel__name">${escape(view.name)}</div>`,
      `<div class="panel__kind">${view.role === 'control-plane' ? 'control plane' : 'worker node'}</div>`,
      row('status', `${dot(color)}${status}`),
      row('version', escape(view.version)),
      row('pods', String(pods)),
      row('age', formatAge(view.createdAt)),
      view.pressure.length > 0 ? row('pressure', view.pressure.join(', ')) : '',
      '<div style="margin-top:12px">',
      row('cpu', m === undefined ? '—' : `${formatCpu(m.cpuMillis)} · ${m.cpuPercent}%`),
      bar(m?.cpuPercent ?? 0),
      row('memory', m === undefined ? '—' : `${formatBytes(m.memBytes)} · ${m.memPercent}%`),
      bar(m?.memPercent ?? 0),
      '</div>',
    ].join('')
  }

  #pod(uid: string): string {
    const view = this.#state.pods.get(uid)
    if (view === undefined) return ''

    const m = this.#state.metrics.pods[uid]
    const hue = `#${hueFor(view.namespace).toString(16).padStart(6, '0')}`
    const healthy = view.ready && view.phase === 'Running'

    return [
      `<div class="panel__name">${escape(view.name)}</div>`,
      `<div class="panel__kind">${dot(hue)}${escape(view.namespace)}</div>`,
      row('phase', `${dot(healthy ? GREEN : RED)}${view.phase}`),
      row('node', escape(view.node ?? 'unscheduled')),
      row('containers', `${view.containersReady[0]}/${view.containersReady[1]}`),
      row('restarts', String(view.restarts)),
      row('age', formatAge(view.createdAt)),
      '<div style="margin-top:12px">',
      // against its limit where there is one: the ceiling is what makes the
      // number mean anything
      row(
        'cpu',
        m === undefined
          ? '—'
          : view.cpuLimitMillis === null
            ? formatCpu(m.cpuMillis)
            : `${formatCpu(m.cpuMillis)} / ${formatCpu(view.cpuLimitMillis)}`,
      ),
      row(
        'memory',
        m === undefined
          ? '—'
          : view.memLimitBytes === null
            ? formatBytes(m.memBytes)
            : `${formatBytes(m.memBytes)} / ${formatBytes(view.memLimitBytes)}`,
      ),
      '</div>',
    ].join('')
  }
}
