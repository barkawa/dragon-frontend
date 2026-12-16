import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { tracksFor } from '../scripts/locus.ts'
import { partitionFor, type Track } from '../src/lib/tracks.ts'

function row(
  position: number,
  distances: string,
  genes = 'B',
  transcripts = 'b',
  chromosome = 'chr1',
) {
  return [
    chromosome,
    position,
    position + 2,
    '+',
    'cg' + position,
    genes,
    genes,
    '',
    transcripts,
    distances,
    'NA',
    'NA',
  ].join('\t')
}

test('promoter assignment uses the closest strictly upstream distance and breaks ties by gene', () => {
  const [track] = tracksFor('B', [
    row(100, '-1500'),
    row(200, '-1499'),
    row(300, '-10;-10', 'B;A', 'b;a'),
    row(400, '-2;-1', 'B;C', 'b;c'),
    row(500, '-1;-2', 'B;A', 'b;a'),
    row(600, '0'),
  ])
  assert.deepEqual(
    track.markers.filter((m) => m.kind === 'promoter').map((m) => m.position),
    [200, 500],
  )
})

test('starts are inferred per chromosome, including winning neighboring transcripts', () => {
  const tracks = tracksFor('B', [
    row(100, '-100;-10;-200', 'B;C;C', 'b;c;d'),
    row(110, '-90;-20;-210', 'B;C;C', 'b;c;d'),
    row(900, '-50', 'B', 'b', 'chr2'),
  ])
  assert.equal(tracks.length, 2)
  assert.equal(tracks[0].strand, '+')
  assert.deepEqual(tracks[0].markers.slice(0, 2), [
    { position: 200, kind: 'start', strand: '+', level: 0 },
    { position: 90, kind: 'neighbor', strand: '-', level: 0 },
  ])
  assert.equal(tracks[1].strand, null)
  assert.equal(tracks[1].markers.length, 1)
  assert.deepEqual(tracksFor('missing', []), [])
})

test('coincident neighboring starts place the forward strand first', () => {
  const [track] = tracksFor('B', [
    row(90, '100;-10;10', 'B;C;D', 'b;c;d'),
    row(110, '100;10;-10', 'B;C;D', 'b;c;d'),
  ])
  assert.deepEqual(track.markers.slice(0, 2), [
    { position: 100, kind: 'neighbor', strand: '+', level: 0 },
    { position: 100, kind: 'neighbor', strand: '-', level: 1 },
  ])
})

test('nearby probes alternate sides in genomic order', () => {
  const [track] = tracksFor(
    'B',
    [104, 101, 103, 102, 10000].map((position) => row(position, '-10')),
  )
  assert.deepEqual(
    track.markers.map((m) => m.level),
    [0, 1, -1, 2, 0],
  )
})

test('bundled FOXA1 locus matches the reference plot', () => {
  const bytes = readFileSync('static/tracks/' + partitionFor('FOXA1') + '.bin')
  const [track]: Track[] = JSON.parse(gunzipSync(bytes).toString()).FOXA1
  assert.equal(track.chromosome, 'chr14')
  assert.equal(track.strand, '-')
  assert.deepEqual(track.islands, [
    [37591636, 37592914],
    [37594458, 37596460],
  ])
  const count = (kind: string) => track.markers.filter((m) => m.kind === kind).length
  assert.equal(count('promoter'), 14)
  assert.equal(count('other'), 6)
  assert.equal(count('start'), 5)
  assert.equal(count('neighbor'), 1)
})
