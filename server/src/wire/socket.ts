import type { WebSocket, WebSocketServer } from 'ws'
import type { MetricsView, SemanticEvent, ServerMessage } from '../../../shared/protocol.js'
import type { DeltaMessage, SnapshotMessage, StoreListener } from '../model/store.js'

export class SocketHub implements StoreListener {
  readonly #wss: WebSocketServer
  readonly #snapshot: () => SnapshotMessage
  readonly #clients = new Set<WebSocket>()

  constructor(wss: WebSocketServer, snapshot: () => SnapshotMessage) {
    this.#wss = wss
    this.#snapshot = snapshot
  }

  attach(): void {
    this.#wss.on('connection', (ws) => {
      this.#clients.add(ws)
      ws.on('close', () => this.#clients.delete(ws))
      ws.on('error', () => this.#clients.delete(ws))
      this.#send(ws, this.#snapshot())
    })
  }

  onDelta(message: DeltaMessage): void {
    this.#broadcast(message)
  }

  onEvents(events: SemanticEvent[]): void {
    this.#broadcast({ type: 'event', events })
  }

  onMetrics(metrics: MetricsView): void {
    this.#broadcast({ type: 'metrics', metrics })
  }

  close(): void {
    for (const ws of this.#clients) ws.close()
    this.#clients.clear()
  }

  #broadcast(message: ServerMessage): void {
    if (this.#clients.size === 0) return
    const payload = JSON.stringify(message)
    for (const ws of this.#clients) {
      if (ws.readyState !== ws.OPEN) continue
      try {
        ws.send(payload)
      } catch {
        this.#clients.delete(ws)
      }
    }
  }

  #send(ws: WebSocket, message: ServerMessage): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message))
  }
}
