export type Feature = { id: number; gene: string; methylation: boolean }
export type Edge = { source: number; target: number; correlation: number; adjusted: number }
export const defaultCutoff = 0.05
export type Selection =
  | { view: 'gene'; root: number; depth: number; cutoff: number }
  | { view: 'neighborhood'; position: number; percentile: number; cutoff: number }
export type Counts = { nodes: number; edges: number }

export function parseFeature(name: string, id: number): Feature {
  const match = /^(.+)_(methylation|expr)$/.exec(name)
  if (!match) throw new Error('Unrecognized feature')
  return { id, gene: match[1], methylation: match[2] === 'methylation' }
}

export function search(features: Feature[], query: string) {
  const term = query.trim().toUpperCase()
  const rank = (gene: string) => (gene === term ? 0 : gene.startsWith(term) ? 1 : 2)
  return features
    .filter((f) => f.gene.toUpperCase().includes(term))
    .sort(
      (a, b) =>
        rank(a.gene.toUpperCase()) - rank(b.gene.toUpperCase()) ||
        a.gene.localeCompare(b.gene) ||
        Number(a.methylation) - Number(b.methylation),
    )
}

export const maxVisibleEdges = 10000

export class Network {
  features: Feature[] = []
  source: Uint32Array
  target: Uint32Array
  correlation: Float64Array
  adjusted: Float64Array

  constructor(size: number) {
    this.source = new Uint32Array(size)
    this.target = new Uint32Array(size)
    this.correlation = new Float64Array(size)
    this.adjusted = new Float64Array(size)
  }

  filter(cutoff: number) {
    // Store incident row indices in one contiguous array, grouped by feature.
    const offsets = new Uint32Array(this.features.length + 1)
    let maximum = 0
    const { source, target, adjusted, correlation } = this

    for (let i = 0; i < adjusted.length; i++) {
      if (adjusted[i] >= cutoff) continue
      offsets[source[i] + 1]++
      offsets[target[i] + 1]++
      maximum = Math.max(maximum, Math.abs(correlation[i]))
    }

    for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1]

    const rows = new Uint32Array(offsets[this.features.length])
    const cursor = offsets.slice()

    for (let i = 0; i < adjusted.length; i++) {
      if (adjusted[i] >= cutoff) continue
      rows[cursor[source[i]]++] = i
      rows[cursor[target[i]]++] = i
    }

    // Sort once per cutoff, and only if Neighborhood view needs the distribution.
    let magnitudes: Float64Array | undefined
    function correlationPercentile(percentile: number) {
      if (!rows.length) return 0
      if (!magnitudes) {
        magnitudes = new Float64Array(rows.length / 2)
        let next = 0
        for (let row = 0; row < adjusted.length; row++) {
          if (adjusted[row] < cutoff) magnitudes[next++] = Math.abs(correlation[row])
        }
        magnitudes.sort()
      }

      const rank = ((magnitudes.length - 1) * percentile) / 100
      const lower = magnitudes[Math.floor(rank)]
      const upper = magnitudes[Math.ceil(rank)]
      return lower + (upper - lower) * (rank - Math.floor(rank))
    }

    return { cutoff, maximum, offsets, rows, correlationPercentile }
  }

  components(index: ReturnType<Network['filter']>, minimum: number) {
    const { offsets, rows } = index
    const seen = new Uint8Array(this.features.length)
    const groups: { root: number; size: number }[] = []
    const compare = (a: number, b: number) => {
      const first = this.features[a]
      const second = this.features[b]
      return (
        first.gene.localeCompare(second.gene) ||
        Number(first.methylation) - Number(second.methylation)
      )
    }

    for (let start = 0; start < seen.length; start++) {
      if (seen[start]) continue
      seen[start] = 1
      const ids = [start]
      let root = start
      let highestDegree = 0
      for (const id of ids) {
        let degree = 0
        for (let j = offsets[id]; j < offsets[id + 1]; j++) {
          const row = rows[j]
          if (Math.abs(this.correlation[row]) < minimum) continue
          degree++
          const neighbor = this.source[row] === id ? this.target[row] : this.source[row]
          if (!seen[neighbor]) {
            seen[neighbor] = 1
            ids.push(neighbor)
          }
        }
        if (degree > highestDegree || (degree === highestDegree && compare(id, root) < 0)) {
          root = id
          highestDegree = degree
        }
      }
      if (ids.length > 1) groups.push({ root, size: ids.length })
    }

    return groups.sort((a, b) => b.size - a.size || compare(a.root, b.root))
  }

  neighborhood(index: ReturnType<Network['filter']>, root: number, depth: number, minimum = 0) {
    const { offsets, rows } = index
    const { source, target, correlation, adjusted } = this
    const ids = [root]
    const seen = new Uint8Array(this.features.length)
    seen[root] = 1

    let start = 0
    for (let hop = 0; hop < depth && start < ids.length; hop++) {
      const end = ids.length
      while (start < end) {
        const id = ids[start++]
        for (let j = offsets[id]; j < offsets[id + 1]; j++) {
          const row = rows[j]
          if (Math.abs(correlation[row]) < minimum) continue
          const neighbor = source[row] === id ? target[row] : source[row]
          if (!seen[neighbor]) {
            seen[neighbor] = 1
            ids.push(neighbor)
          }
        }
      }
    }

    // Count dense neighborhoods without allocating millions of edge objects.
    let count = 0
    const edges: Edge[] = []
    for (const id of ids) {
      for (let j = offsets[id]; j < offsets[id + 1]; j++) {
        const row = rows[j]
        if (source[row] !== id || !seen[target[row]]) continue
        if (Math.abs(correlation[row]) < minimum) continue
        count++
        if (count <= maxVisibleEdges)
          edges.push({
            source: id,
            target: target[row],
            correlation: correlation[row],
            adjusted: adjusted[row],
          })
      }
    }
    return { ids, edges, counts: { nodes: ids.length, edges: count } }
  }
}

export function edgeStyle(value: number, maximum: number) {
  // Expand the weak end of the scale to keep small correlations legible.
  const fraction = maximum ? Math.abs(value) / maximum : 0
  const strength = fraction <= 0.25 ? fraction * 2 : 0.5 + (fraction - 0.25) / 1.5
  const endpoint = value < 0 ? [27, 94, 196] : [208, 36, 49]
  const rgb = endpoint.map((channel, i) =>
    Math.round([204, 210, 217][i] * (1 - strength) + channel * strength),
  )
  return { color: 'rgb(' + rgb.join(',') + ')', width: 1.6 + 5 * strength }
}
