import { parquetMetadataAsync, parquetRead } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'
import { Network, parseFeature } from './network.ts'

export async function readNetwork(blob: Blob, progress: (percent: number) => void) {
  const file = {
    byteLength: blob.size,
    slice: (start: number, end?: number) => blob.slice(start, end).arrayBuffer(),
  }
  const metadata = await parquetMetadataAsync(file)
  const columns = ['feature_1', 'feature_2', 'partial_correlation', 'p_adjusted']
  const size = Number(metadata.num_rows)
  if (!size || !columns.every((name) => metadata.schema.some((c) => c.name === name)))
    throw new Error('Missing edge data')

  const network = new Network(size)
  const ids = new Map<string, number>()
  function featureId(name: string) {
    const known = ids.get(name)
    if (known !== undefined) return known
    const id = ids.size
    network.features.push(parseFeature(name, id))
    ids.set(name, id)
    return id
  }

  let rowStart = 0
  for (const group of metadata.row_groups) {
    const rowEnd = rowStart + Number(group.num_rows)
    const chunks: { name: string; values: ArrayLike<unknown>; offset: number }[] = []
    await parquetRead({
      file,
      metadata,
      compressors,
      columns,
      rowStart,
      rowEnd,
      onChunk({ columnName, columnData, rowStart: offset }) {
        chunks.push({ name: columnName, values: columnData, offset })
      },
    })
    const lengths = new Map<string, number>()
    for (const { name, values, offset } of chunks) {
      lengths.set(name, (lengths.get(name) ?? 0) + values.length)
      if (name === 'feature_1' || name === 'feature_2') {
        const endpoints = name === 'feature_1' ? network.source : network.target
        for (let i = 0; i < values.length; i++) {
          const value = values[i]
          if (typeof value !== 'string') throw new Error('Missing feature')
          endpoints[offset + i] = featureId(value)
        }
        continue
      }

      const isAdjusted = name === 'p_adjusted'
      const numbers = isAdjusted ? network.adjusted : network.correlation
      for (let i = 0; i < values.length; i++) {
        const value = values[i]
        if (
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          Math.abs(value) > 1 ||
          (isAdjusted && value < 0)
        )
          throw new Error('Invalid edge data')
        numbers[offset + i] = value
      }
    }
    if (columns.some((name) => lengths.get(name) !== rowEnd - rowStart))
      throw new Error('Incomplete column')
    rowStart = rowEnd
    progress(Math.round((100 * rowEnd) / size))
  }
  return network
}
