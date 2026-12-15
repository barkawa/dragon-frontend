import { createLayout, type LayoutNode } from './layout.ts'
import { readNetwork } from './read.ts'
import { maxVisibleEdges } from './network.ts'
import type { Network, Feature, Selection, Counts, Edge } from './network.ts'

export type Drag = {
  type: 'drag'
  version: number
  id: number
  x: number
  y: number
  released: boolean
}
export type Frame = { type: 'positions'; version: number; positions: Float32Array }
export type Request = Drag | { file: File } | (Selection & { version: number; confirmed: boolean })
export type Response =
  | { type: 'progress'; percent: number }
  | { type: 'loaded'; features: Feature[] }
  | { type: 'error' }
  | { type: 'warning'; version: number; counts: Counts; blocked: boolean }
  | { type: 'graph'; version: number; nodes: LayoutNode[]; edges: Edge[]; maximum: number }

let network: Network
let index: ReturnType<Network['filter']> | undefined
let latest = 0
let layout: ReturnType<typeof createLayout> | undefined

function send(message: Response) {
  self.postMessage(message)
}

self.onmessage = async ({ data }: { data: Request }) => {
  try {
    if ('file' in data) {
      network = await readNetwork(data.file, (percent) => send({ type: 'progress', percent }))
      send({ type: 'loaded', features: network.features })
      return
    }

    if ('type' in data) {
      if (!layout || latest !== data.version) return
      const { simulation, byId, nodes } = layout
      const node = byId.get(data.id)
      if (!node) return

      node.x = data.x
      node.y = data.y
      const fixed = !data.released || node === nodes[0]
      node.fx = fixed ? data.x : undefined
      node.fy = fixed ? data.y : undefined
      // Each movement adds energy. The simulation settles when the pointer stops.
      simulation.alpha(0.18).restart()
      return
    }

    layout?.simulation.stop()
    layout = undefined
    const { root, depth, cutoff, version, confirmed } = data
    latest = version
    if (index?.cutoff !== cutoff) index = network.filter(cutoff)
    const { maximum } = index
    const { ids, counts, edges } = network.neighborhood(index, root, depth)
    const blocked = counts.edges > maxVisibleEdges || counts.nodes > 2000
    if (blocked || (!confirmed && (counts.nodes > 300 || counts.edges > 1000))) {
      send({ type: 'warning', version, counts, blocked })
      return
    }

    layout = createLayout(ids, edges, network.features)
    const { simulation, nodes } = layout
    for (let i = 0; i < 140; i += 10) {
      simulation.tick(10)
      if (nodes.length > 100) await new Promise((resolve) => setTimeout(resolve, 0))
      if (latest !== version) return
    }
    send({ type: 'graph', version, nodes, edges, maximum })

    // Only positions change during a drag. Avoid copying all the edge metadata per tick.
    function sendPositions() {
      const positions = new Float32Array(nodes.length * 2)
      nodes.forEach((node, i) => {
        positions[2 * i] = node.x
        positions[2 * i + 1] = node.y
      })
      self.postMessage({ type: 'positions', version, positions } satisfies Frame, {
        transfer: [positions.buffer],
      })
    }
    simulation.on('tick', sendPositions)
  } catch (error) {
    console.error(error)
    send({ type: 'error' })
  }
}
