import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { SocketHub } from '../src/wire/socket.js'
import { EMPTY_METRICS, type ServerMessage } from '../../shared/protocol.js'

let wss: WebSocketServer | null = null

afterEach(() => {
  wss?.close()
  wss = null
})

const snapshot = () => ({ type: 'snapshot' as const, nodes: [], pods: [], metrics: EMPTY_METRICS })

/**
 * A client that buffers from the moment it is created. The hub sends the
 * snapshot the instant the connection lands, so a listener attached after
 * 'open' would miss it.
 */
class Client {
  readonly ws: WebSocket
  readonly #queue: ServerMessage[] = []
  #waiting: ((m: ServerMessage) => void) | null = null

  constructor(port: number) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`)
    this.ws.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage
      if (this.#waiting !== null) {
        const resolve = this.#waiting
        this.#waiting = null
        resolve(message)
      } else {
        this.#queue.push(message)
      }
    })
  }

  opened(): Promise<Client> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve(this))
      this.ws.once('error', reject)
    })
  }

  next(): Promise<ServerMessage> {
    const buffered = this.#queue.shift()
    if (buffered !== undefined) return Promise.resolve(buffered)
    return new Promise((resolve) => {
      this.#waiting = resolve
    })
  }
}

const connect = (port: number): Promise<Client> => new Client(port).opened()

/** Resolves only once the server is bound, so address() has a real port. */
const listen = async (): Promise<{ hub: SocketHub; port: number }> => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  wss = server
  const hub = new SocketHub(server, snapshot)
  hub.attach()
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  return { hub, port: (server.address() as { port: number }).port }
}

describe('SocketHub', () => {
  it('sends a snapshot on connect', async () => {
    const { port } = await listen()
    const client = await connect(port)
    expect((await client.next()).type).toBe('snapshot')
    client.ws.close()
  })

  it('broadcasts to every client', async () => {
    const { hub, port } = await listen()
    const a = await connect(port)
    const b = await connect(port)
    await a.next()
    await b.next()

    hub.onEvents([{ kind: 'node.joined', name: 'control-plane' }])
    const [ma, mb] = await Promise.all([a.next(), b.next()])

    expect(ma).toEqual({ type: 'event', events: [{ kind: 'node.joined', name: 'control-plane' }] })
    expect(mb).toEqual(ma)
    a.ws.close()
    b.ws.close()
  })

  it('survives a client disconnecting mid-broadcast', async () => {
    const { hub, port } = await listen()
    const client = await connect(port)
    await client.next()
    client.ws.terminate()
    await new Promise((r) => setTimeout(r, 30))
    expect(() => hub.onMetrics(EMPTY_METRICS)).not.toThrow()
  })
})
