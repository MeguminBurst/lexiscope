export type Source = { title: string; text: string }
export type Split = 'words' | 'chars'
export type Token = { term: string; start: number; end: number }
export type Posting = { id: number; positions: number[] }
export type Entry = Source & { tokens: Token[] }
export type Catalog = {
  docs: Entry[]
  dictionary: Map<string, Posting[]>
  mode: Split
  count: number
  average: number
}
export type Settings = { k1: number; b: number; all: boolean }
export const defaults: Settings = { k1: 1.2, b: 0.75, all: false }
export type Factor = { term: string; tf: number; df: number; idf: number; weight: number; score: number }
export type Hit = { id: number; score: number; factors: Factor[]; matched: number }
export type Search = { hits: Hit[]; terms: string[]; visited: number }
export const limits = {
  bytes: 2_000_000,
  docs: 500,
  title: 180,
  body: 100_000,
  tokens: 180_000,
  terms: 32,
  query: 256,
}

const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : undefined
export const normalize = (s: string) => s.normalize('NFKC').toLowerCase()

/**
 * Offsets always point into the original UTF-16 string. Normalization happens
 * only after tokenization, so even a ligature or a surrogate pair highlights
 * the exact source substring. An exceptionally long unbroken line is chunked
 * to keep repeated segment access bounded.
 */
export function tokenize(text: string, mode: Split = 'words'): Token[] {
  const tokens: Token[] = []
  function put(word: string, offset: number) {
    const term = normalize(word)
    if (/[\p{L}\p{N}]/u.test(term)) tokens.push({ term, start: offset, end: offset + word.length })
  }
  if (mode === 'chars') {
    for (const match of text.matchAll(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}_])+/gu))
      put(match[0], match.index)
    return tokens
  }
  if (!segmenter) throw Error('当前浏览器不支持词语分词，请切换为汉字模式。')
  for (let p = 0; p < text.length; ) {
    let end = Math.min(text.length, p + 4096)
    if (end < text.length) {
      const split = text.lastIndexOf('\n', end - 1)
      if (split >= p + 2048) end = split + 1
      if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--
    }
    for (const part of segmenter.segment(text.slice(p, end))) {
      if (part.isWordLike) put(part.segment, p + part.index)
    }
    p = end
  }
  return tokens
}
export function validate(source: unknown): Source[] {
  if (!Array.isArray(source) || !source.length || source.length > limits.docs)
    throw Error('文集需要包含 1 到 500 篇文档。')
  let chars = 0
  return source.map((raw, i) => {
    if (
      typeof raw?.title !== 'string' ||
      !raw.title.trim() ||
      typeof raw?.text !== 'string' ||
      !raw.text.trim()
    )
      throw Error(`第 ${i + 1} 篇缺少非空 title 或 text。`)
    if (
      raw.title.length > limits.title ||
      raw.text.length > limits.body ||
      /[\u0000]/.test(raw.text + raw.title)
    )
      throw Error(`第 ${i + 1} 篇超长或包含空字节。标题最多 180，正文最多 100,000 个 UTF-16 单元。`)
    chars += raw.title.length + raw.text.length
    if (chars > limits.bytes) throw Error('文集过大，请分批导入。')
    return { title: raw.title.trim(), text: raw.text }
  })
}
export function index(source: unknown, mode: Split = 'words'): Catalog {
  const dictionary = new Map<string, Posting[]>()
  let count = 0
  const docs = validate(source).map((doc, id) => {
    const tokens = tokenize(doc.title + '\n' + doc.text, mode)
    count += tokens.length
    if (count > limits.tokens) throw Error('词元总数超过 180,000，请缩小文集。')
    for (let n = 0; n < tokens.length; n++) {
      const key = tokens[n].term
      let list = dictionary.get(key)
      if (!list) {
        list = []
        dictionary.set(key, list)
      }
      let item = list.at(-1)
      if (item?.id !== id) {
        item = { id, positions: [] }
        list.push(item)
      }
      item.positions.push(n)
    }
    return { ...doc, tokens }
  })
  if (!count) throw Error('未发现可检索文字。')
  return { docs, dictionary, count, average: count / docs.length, mode }
}
export function factor(
  term: string,
  tf: number,
  df: number,
  n: number,
  length: number,
  avg: number,
  opts: Settings,
): Factor {
  const { k1, b } = opts
  const idf = Math.log1p((n - df + 0.5) / (df + 0.5))
  const weight = tf === 0 ? 0 : (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * length) / avg))
  return { term, tf, df, idf, weight, score: idf * weight }
}
export function search(cat: Catalog, query: string, opts: Settings = defaults): Search {
  if (query.length > limits.query) throw Error('查询过长。')
  if (
    ![opts.k1, opts.b].every(Number.isFinite) ||
    opts.k1 < 0 ||
    opts.k1 > 3 ||
    opts.b < 0 ||
    opts.b > 1
  )
    throw Error('参数超出范围。')
  const terms = [...new Set(tokenize(query, cat.mode).map((t) => t.term))]
  if (terms.length > limits.terms) throw Error('请将查询缩短到 32 个不同词以内。')
  if (!terms.length) {
    if (query.trim()) throw Error('请输入汉字、字母或数字。')
    return {
      terms,
      hits: cat.docs.map((_, id) => ({ id, score: 0, factors: [], matched: 0 })),
      visited: 0,
    }
  }
  const candidates = new Map<number, Map<string, number>>()
  let visited = 0
  for (const term of terms) {
    const postings = cat.dictionary.get(term) ?? []
    visited += postings.length
    for (const post of postings) {
      let row = candidates.get(post.id)
      if (!row) {
        row = new Map()
        candidates.set(post.id, row)
      }
      row.set(term, post.positions.length)
    }
  }
  const hits: Hit[] = []
  for (const [id, row] of candidates) {
    if (opts.all && row.size !== terms.length) continue
    const factors = terms.map((term) =>
      factor(
        term,
        row.get(term) ?? 0,
        cat.dictionary.get(term)?.length ?? 0,
        cat.docs.length,
        cat.docs[id].tokens.length,
        cat.average,
        opts,
      ),
    )
    hits.push({ id, matched: row.size, factors, score: factors.reduce((sum, f) => sum + f.score, 0) })
  }
  hits.sort((a, b) => b.score - a.score || a.id - b.id)
  return { terms, hits, visited }
}
