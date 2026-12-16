import { partitionFor, type Track } from './tracks.ts'

type Partition = Record<string, Track[]>
export type TrackResult = { gene: string; tracks: Track[] | null }

const cache = new Map<number, Partition>()

async function loadPartition(index: number) {
  const cached = cache.get(index)
  if (cached) return cached

  const response = await fetch(`${import.meta.env.APP_BASE}/tracks/${index}.bin`)
  if (!response.ok || !response.body) throw new Error('Missing tracks')

  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const partition: Partition = await new Response(stream).json()
  cache.set(index, partition)
  return partition
}

self.onmessage = async ({ data: gene }: MessageEvent<string>) => {
  try {
    const partition = await loadPartition(partitionFor(gene))
    const tracks = Object.hasOwn(partition, gene) ? partition[gene] : []
    self.postMessage({ gene, tracks } satisfies TrackResult)
  } catch {
    self.postMessage({ gene, tracks: null } satisfies TrackResult)
  }
}
