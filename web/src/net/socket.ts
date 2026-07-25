import type { ServerMessage } from '../../../shared/protocol.js'

const BASE_DELAY = 500
const MAX_DELAY = 30_000

export type SocketStatus = 'open' | 'closed'

export interface SocketHandlers {
  onMessage(message: ServerMessage): void
  onStatus(status: SocketStatus): void
}

export class AuroraSocket {
  readonly #url: string
  readonly #handlers: SocketHandlers
  #ws: WebSocket | null = null
  #attempt = 0
  #retry: ReturnType<typeof setTimeout> | null = null
  #closed = false

  constructor(url: string, handlers: SocketHandlers) {
    this.#url = url
    this.#handlers = handlers
  }

  connect(): void {
    if (this.#closed) return
    const ws = new WebSocket(this.#url)
    this.#ws = ws

    ws.addEventListener('open', () => {
      this.#attempt = 0
      this.#handlers.onStatus('open')
    })

    ws.addEventListener('message', (ev) => {
      try {
        this.#handlers.onMessage(JSON.parse(String(ev.data)) as ServerMessage)
      } catch {
        // a malformed frame is not worth tearing the scene down for
      }
    })

    ws.addEventListener('close', () => {
      if (this.#closed) return
      this.#handlers.onStatus('closed')
      const delay = Math.min(BASE_DELAY * 2 ** this.#attempt++, MAX_DELAY)
      this.#retry = setTimeout(() => this.connect(), delay)
    })

    ws.addEventListener('error', () => ws.close())
  }

  close(): void {
    this.#closed = true
    if (this.#retry !== null) clearTimeout(this.#retry)
    this.#ws?.close()
  }
}
