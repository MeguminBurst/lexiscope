import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { index, tokenize, search, defaults, factor, validate } from '../src/engine.ts'
import { parseFiles } from '../src/import.ts'
import { sample } from '../src/fixture.ts'
const tiny = index([
  { title: 'Alpha', text: 'alpha alpha beta' },
  { title: 'Beta', text: 'Beta BETA' },
  { title: 'Gamma', text: 'alpha beta' },
])
test('UTF-16 positions survive Unicode normalization and surrogate pairs', () => {
  const s = '🌊ＡＢＣ café 录音'
  const t = tokenize(s)
  assert.deepEqual(
    t.map((x) => x.term),
    ['abc', 'café', '录音'],
  )
  assert.equal(s.slice(t[0].start, t[0].end), 'ＡＢＣ')
  assert.equal(s.slice(t[2].start, t[2].end), '录音')
})
test('Han character mode retains English words and numbers', () => {
  assert.deepEqual(
    tokenize('潮汐Field 海岸 2026', 'chars').map((x) => x.term),
    ['潮', '汐', 'field', '海', '岸', '2026'],
  )
})
test('long paragraphs keep correct absolute offsets', () => {
  const text = 'a '.repeat(2047) + 'a🌊 wave'
  const tok = tokenize(text).at(-1)!
  assert.equal(tok.start, text.indexOf('wave'))
})
test('title and body can both contribute indexed positions', () => {
  assert.deepEqual(tiny.dictionary.get('alpha'), [
    { id: 0, positions: [0, 1, 2] },
    { id: 2, positions: [1] },
  ])
  assert.equal(tiny.count, 10)
  assert.equal(tiny.average, 10 / 3)
})
test('AND, OR, unknown words, and deduplication', () => {
  assert.deepEqual(
    search(tiny, 'alpha beta', { ...defaults, all: true })
      .hits.map((x) => x.id)
      .sort(),
    [0, 2],
  )
  assert.equal(search(tiny, 'alpha beta').hits.length, 3)
  assert.equal(search(tiny, 'alpha absent', { ...defaults, all: true }).hits.length, 0)
  assert.deepEqual(search(tiny, 'ALPHA alpha'), search(tiny, 'alpha'))
  assert.equal(search(tiny, 'absent').visited, 0)
})
test('blank query returns input order', () => {
  assert.deepEqual(
    search(tiny, ' ').hits.map((x) => x.id),
    [0, 1, 2],
  )
  assert.throws(() => search(tiny, '???'))
})
test('equal scores use input order', () => {
  assert.deepEqual(
    search(tiny, 'beta', { ...defaults, k1: 0 }).hits.map((x) => x.id),
    [0, 1, 2],
  )
})
test('k1 = 0 handles missing terms without NaN', () => {
  const result = search(tiny, 'alpha other', { k1: 0, b: 1, all: false })
  for (const h of result.hits) {
    assert.equal(h.factors[1].score, 0)
    assert.equal(h.factors[0].score, h.factors[0].idf)
  }
})
test('inverse document frequency is positive even for a ubiquitous term', () => {
  assert.ok(Math.abs(factor('beta', 3, 3, 3, 3, 3, defaults).idf - Math.log(8 / 7)) < 1e-12)
})
test('zero length normalization ignores document length', () => {
  const c = { ...defaults, b: 0 }
  assert.equal(factor('a', 2, 1, 3, 10, 9, c).score, factor('a', 2, 1, 3, 100, 9, c).score)
})
test('reject invalid settings, long input and empty indexes', () => {
  assert.throws(() => search(tiny, 'beta', { ...defaults, b: 2 }))
  assert.throws(() => search(tiny, 'beta', { ...defaults, k1: NaN }))
  assert.throws(() => search(tiny, 'a'.repeat(257)))
  assert.throws(() => search(tiny, Array.from({ length: 40 }, (_, i) => i).join(' ')))
  assert.throws(() => index([{ title: '!!!', text: '...' }]))
  assert.throws(() => validate([]))
  assert.throws(() => validate([{ title: 'a', text: '\u0000' }]))
})
test('each posting points to an exact source token', () => {
  const c = index(sample)
  let count = 0
  for (const [term, list] of c.dictionary) {
    for (const p of list)
      for (const pos of p.positions) {
        assert.equal(c.docs[p.id].tokens[pos].term, term)
        count++
      }
  }
  assert.equal(count, c.count)
})
function local(name: string, body: string) {
  const data = new TextEncoder().encode(body)
  return { name, size: data.length, arrayBuffer: async () => data.buffer }
}
test('mixed JSON and text import is atomic and ignores unrelated keys', async () => {
  assert.deepEqual(
    await parseFiles([
      local('alpha.MD', 'Alpha'),
      local('b.json', '[{"title":"B","text":"Beta","private":1}]'),
    ]),
    [
      { title: 'alpha', text: 'Alpha' },
      { title: 'B', text: 'Beta' },
    ],
  )
  await assert.rejects(() => parseFiles([local('ok.txt', 'OK'), local('bad.json', '[null]')]))
  await assert.rejects(() => parseFiles([local('sample.exe', 'wrong')]))
})
test('size checks precede I/O; invalid UTF-8 rejected', async () => {
  let reads = 0
  await assert.rejects(() =>
    parseFiles([
      {
        name: 'big.txt',
        size: 2_000_001,
        arrayBuffer: async () => {
          reads++
          return new ArrayBuffer(2)
        },
      },
    ]),
  )
  assert.equal(reads, 0)
  await assert.rejects(() =>
    parseFiles([{ name: 'bad.txt', size: 1, arrayBuffer: async () => new Uint8Array([255]).buffer }]),
  )
})
test('readable CLI output, JSON mode and failure exit', () => {
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ['dist/lexiscope.mjs', ...args], { encoding: 'utf8' })
  const q = cli('night field', '--json', '--all')
  assert.equal(q.status, 0)
  assert.ok(JSON.parse(q.stdout).hits.length >= 2)
  assert.equal(cli('MIT', 'nonexistent.txt').status, 1)
  assert.equal(
    JSON.parse(cli('tide', '--json', 'examples/journals.json').stdout).hits[0].title,
    'Field notes',
  )
  assert.equal(cli('alpha', '--b=1.2').status, 1)
  assert.match(cli('field').stdout, /D\d{3}/)
})
// Independent, exhaustive comparison. No postings or score helpers are used.
test('240 seeded searches match a full scan for rank and per-document score', () => {
  let state = 628
  const next = (limit: number) => {
    state = (state * 16807) % 2147483647
    return state % limit
  }
  const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven']
  const random = (max: number) => Array.from({ length: next(max) + 1 }, () => words[next(words.length)])
  for (let round = 0; round < 24; round++) {
    const corpus = Array.from({ length: next(20) + 3 }, () => random(36))
    const c = index(corpus.map((doc) => ({ title: 'Note', text: doc.join(' ') })))
    const N = corpus.length,
      avg = corpus.reduce((s, d) => s + d.length + 1, 0) / N
    for (let j = 0; j < 10; j++) {
      const all = !!next(2),
        b = next(11) / 10,
        k1 = next(31) / 10
      const q = [...new Set(random(4))]
      const actual = search(c, q.join(' '), { all, b, k1 })
      const expected = corpus
        .map((doc, id) => {
          let score = 0,
            matched = 0
          for (const t of q) {
            const tf = doc.filter((x) => x === t).length
            if (!tf) continue
            const df = corpus.filter((d) => d.includes(t)).length
            const idf = Math.log((N + 1) / (df + 0.5))
            score += (idf * (k1 + 1)) / (1 + (k1 * (1 - b + (b * (doc.length + 1)) / avg)) / tf)
            matched++
          }
          return { id, score, matched }
        })
        .filter((h) => (all ? h.matched === q.length : h.matched > 0))
      assert.equal(actual.hits.length, expected.length)
      for (const [i, h] of actual.hits.entries()) {
        const match = expected.find((x) => x.id === h.id)!
        assert.ok(Math.abs(match.score - h.score) < 1e-10)
        if (i) assert.ok(actual.hits[i - 1].score >= match.score - 1e-10)
      }
    }
  }
})
