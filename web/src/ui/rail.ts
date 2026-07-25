import './rail.css'
import type { SemanticEvent } from '../../../shared/protocol.js'
import type { ClusterState } from '../state/cluster.js'
import type { NamespaceFocus } from '../state/focus.js'
import type { NamespacePalette } from '../state/namespacePalette.js'
import { clusterTotals, rollupNamespaces, type NamespaceRow } from '../state/namespaceRollup.js'

const MAX_EVENTS = 8

/** Short, past-tense labels. The ticker has one line and no room to explain. */
const VERBS: Partial<Record<SemanticEvent['kind'], string>> = {
  'pod.scheduled': 'sched',
  'pod.pulling': 'pull',
  'pod.ready': 'ready',
  'pod.restart': 'restart',
  'pod.crashloop': 'crash',
  'pod.oomkilled': 'oom',
  'pod.terminating': 'gone',
  'pod.migrated': 'moved',
  'node.joined': 'joined',
  'node.notready': 'notready',
  'node.recovered': 'back',
  'node.pressure': 'pressure',
  'node.cordoned': 'cordon',
  'node.uncordoned': 'uncordon',
}

/** Heartbeats are deliberately absent: eight a minute would drown everything. */
const BAD = new Set<SemanticEvent['kind']>([
  'pod.crashloop',
  'pod.oomkilled',
  'pod.restart',
  'node.notready',
])

const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`

/**
 * The left rail: what is running, what colour it is, and what just happened.
 * Read-only, like the rest of Aurora, and desktop-only, because on a phone
 * it would cover the thing it describes.
 */
export class Rail {
  readonly #state: ClusterState
  readonly #palette: NamespacePalette
  readonly #focus: NamespaceFocus

  readonly #root = document.createElement('aside')
  readonly #totals = document.createElement('div')
  readonly #list = document.createElement('div')
  readonly #ticker = document.createElement('div')
  readonly #clear = document.createElement('span')

  constructor(state: ClusterState, palette: NamespacePalette, focus: NamespaceFocus) {
    this.#state = state
    this.#palette = palette
    this.#focus = focus

    this.#root.className = 'rail'

    const title = document.createElement('div')
    title.className = 'rail__title'
    title.textContent = 'aurora'

    this.#totals.className = 'rail__totals'

    const heading = document.createElement('div')
    heading.className = 'rail__heading'
    const label = document.createElement('span')
    label.textContent = 'namespaces'
    this.#clear.className = 'rail__clear'
    this.#clear.textContent = 'clear'
    this.#clear.dataset['shown'] = 'false'
    this.#clear.addEventListener('click', () => this.#focus.clear())
    heading.append(label, this.#clear)

    this.#list.className = 'rail__list'

    const activity = document.createElement('div')
    activity.className = 'rail__heading'
    const activityLabel = document.createElement('span')
    activityLabel.textContent = 'activity'
    activity.append(activityLabel)

    this.#ticker.className = 'rail__ticker'
    this.#markQuiet()

    this.#root.append(title, this.#totals, heading, this.#list, activity, this.#ticker)
    document.body.append(this.#root)

    // leaving the rail entirely must drop any hover preview
    this.#root.addEventListener('pointerleave', () => this.#focus.preview(null))
    focus.onChange(() => this.#paintRows())
  }

  /** A healthy cluster emits almost nothing, so say so rather than look broken. */
  #markQuiet(): void {
    if (this.#ticker.childElementCount > 0) return
    const quiet = document.createElement('div')
    quiet.className = 'rail__quiet'
    quiet.textContent = 'all quiet'
    this.#ticker.append(quiet)
  }

  refresh(): void {
    const t = clusterTotals(this.#state)
    this.#totals.innerHTML =
      `<div><b>${t.nodes}</b> nodes &middot; <b>${t.pods}</b> pods</div>` +
      `<div><b>${t.cpuPercent}%</b> cpu &middot; <b>${t.memPercent}%</b> mem</div>`
    this.#paintRows()
  }

  #paintRows(): void {
    this.#clear.dataset['shown'] = String(this.#focus.active)
    this.#list.replaceChildren(...rollupNamespaces(this.#state).map((row) => this.#buildRow(row)))
  }

  #buildRow(row: NamespaceRow): HTMLElement {
    const el = document.createElement('div')
    el.className = 'rail__row'
    el.dataset['on'] = String(this.#focus.isSelected(row.name))
    el.title = `${row.name} — ${row.pods} pods`

    const dot = document.createElement('span')
    dot.className = 'rail__dot'
    dot.style.background = hex(this.#palette.colorOf(row.name))

    const name = document.createElement('span')
    name.className = 'rail__name'
    name.textContent = row.name

    const count = document.createElement('span')
    count.className = 'rail__count'
    count.textContent = String(row.pods)

    el.append(dot, name, count)
    el.addEventListener('click', () => this.#focus.toggle(row.name))
    el.addEventListener('pointerenter', () => this.#focus.preview(row.name))
    return el
  }

  push(event: SemanticEvent): void {
    const verb = VERBS[event.kind]
    if (verb === undefined) return

    const pod = 'uid' in event ? this.#state.pods.get(event.uid) : undefined
    const label = 'uid' in event ? (pod?.name ?? 'pod') : event.name
    const where = 'uid' in event ? (pod?.namespace ?? '') : 'node'

    const line = document.createElement('div')
    line.className = 'rail__event'
    line.dataset['bad'] = String(BAD.has(event.kind))
    line.title = `${verb} ${label} ${where}`.trim()
    line.innerHTML = `<i>${escape(verb)}</i><span>${escape(label)}</span>`

    this.#ticker.querySelector('.rail__quiet')?.remove()
    this.#ticker.prepend(line)
    while (this.#ticker.childElementCount > MAX_EVENTS) this.#ticker.lastElementChild?.remove()
  }
}
