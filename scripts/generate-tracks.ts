import { createReadStream } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { gzipSync } from 'node:zlib'
import { partitionCount, partitionFor } from '../src/lib/tracks.ts'
import { tracksFor } from './locus.ts'

const path = process.argv[2]
if (!path) throw new Error('Supply the path to HM450.hg38.manifest.gencode.v36.tsv')

const partitions = Array.from({ length: partitionCount }, () => new Map<string, string[]>())
const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity })
let header = true
for await (const line of lines) {
  if (header) {
    const columns =
      'CpG_chrm CpG_beg CpG_end probe_strand probeID genesUniq geneNames transcriptTypes transcriptIDs distToTSS CGI CGIposition'
    if (line !== columns.split(' ').join('\t')) throw new Error('Unexpected HM450 columns')
    header = false
    continue
  }
  const [chromosome, position, , , , names] = line.split('\t', 6)
  if (chromosome === 'NA' || position === 'NA' || names === 'NA') continue
  for (const gene of names.split(';')) {
    const partition = partitions[partitionFor(gene)]
    const rows = partition.get(gene) ?? []
    rows.push(line)
    partition.set(gene, rows)
  }
}

const count = partitions.reduce((sum, partition) => sum + partition.size, 0)
if (!count) throw new Error('No mapped genes')
await mkdir('static/tracks', { recursive: true })
for (const [index, partition] of partitions.entries()) {
  const tracks = Object.fromEntries(
    [...partition].map(([gene, rows]) => [gene, tracksFor(gene, rows)]),
  )
  const bytes = gzipSync(JSON.stringify(tracks), { level: 9 })
  await writeFile('static/tracks/' + index + '.bin', bytes)
}
console.log('Generated HM450 tracks for', count, 'genes')
