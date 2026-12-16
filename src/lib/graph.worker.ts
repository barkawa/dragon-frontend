import { settleLayout, type Layout, type LayoutNode } from './layout.ts'
import { measureOrientations } from './orientation.ts'
import { readNetwork } from './read.ts'
import { defaultCutoff, maxVisibleEdges } from './network.ts'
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
export type Neighborhood = { root: number; position: number; total: number }
export type Response =
  | { type: 'progress'; percent: number }
  | { type: 'loaded'; features: Feature[] }
  | { type: 'error' }
  | { type: 'empty'; version: number }
  | {
      type: 'warning'
      neighborhood?: Neighborhood
      version: number
      counts: Counts
      blocked: boolean
    }
  | {
      type: 'graph'
      neighborhood?: Neighborhood
      version: number
      nodes: LayoutNode[]
      orientations: ReturnType<typeof measureOrientations>
      edges: Edge[]
      maximum: number
    }

let network: Network
let index: ReturnType<Network['filter']>
let cache: { minimum: number; groups: ReturnType<Network['components']> } | undefined
let latest = 0
let layout: Layout | undefined

function send(message: Response) {
  self.postMessage(message)
}

self.onmessage = async ({ data }: { data: Request }) => {
  try {
    if ('file' in data) {
      network = await readNetwork(data.file, (percent) => send({ type: 'progress', percent }))
      index = network.filter(defaultCutoff)
      cache = undefined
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
    const { cutoff, version, confirmed } = data
    latest = version
    if (index.cutoff !== cutoff) {
      index = network.filter(cutoff)
      cache = undefined
    }
    const { maximum } = index
    let neighborhood: Neighborhood | undefined
    let selection
    if (data.view === 'neighborhood') {
      const { percentile, position } = data
      const minimum = index.correlationPercentile(percentile)
      if (cache?.minimum !== minimum) {
        cache = { minimum, groups: network.components(index, minimum) }
      }
      const group = cache.groups[position]
      if (!group) {
        send({ type: 'empty', version })
        return
      }
      neighborhood = { root: group.root, position, total: cache.groups.length }
      selection = network.neighborhood(index, group.root, Infinity, minimum)
    } else {
      selection = network.neighborhood(index, data.root, data.depth)
    }

    const { ids, counts, edges } = selection
    const blocked = counts.edges > maxVisibleEdges || counts.nodes > 2000
    if (blocked || (!confirmed && (counts.nodes > 300 || counts.edges > 1000))) {
      send({ type: 'warning', version, neighborhood, counts, blocked })
      return
    }

    const settled = await settleLayout(ids, edges, network.features, () => latest !== version)
    if (!settled || latest !== version) return

    layout = settled
    const { simulation, nodes } = settled
    const orientations = measureOrientations(nodes)
    send({ type: 'graph', version, neighborhood, nodes, edges, maximum, orientations })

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
