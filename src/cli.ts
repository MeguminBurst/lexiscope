import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { index, search, defaults, limits } from './engine.ts'
import { parseFiles } from './import.ts'
import { sample } from './fixture.ts'

const usage = [
  'LexiScope 0.1.0',
  'node dist/lexiscope.mjs QUERY [--all] [--chars] [--json] [--k1=1.2] [--b=0.75] [--] [FILE ...]',
  'Pass UTF-8 TXT, Markdown or JSON files. Without files, searches the example corpus.',
].join('\n')
function numeric(s: string) {
  const v = s.slice(s.indexOf('=') + 1)
  if (!v.trim() || !Number.isFinite(Number(v))) throw Error('无效参数 ' + s)
  return Number(v)
}
function printable(s: string) {
  return s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
}
async function main() {
  const [query, ...args] = process.argv.slice(2)
  if (query === undefined || query === '--help') {
    console.log(usage)
    return
  }
  const options = { ...defaults }
  const files: string[] = []
  let chars = false,
    json = false,
    after = false
  for (const arg of args) {
    if (after || !arg.startsWith('--')) files.push(arg)
    else if (arg === '--') after = true
    else if (arg === '--all') options.all = true
    else if (arg === '--chars') chars = true
    else if (arg === '--json') json = true
    else if (arg.startsWith('--k1=')) options.k1 = numeric(arg)
    else if (arg.startsWith('--b=')) options.b = numeric(arg)
    else throw Error('未识别的参数 ' + arg)
  }
  if (files.length > limits.docs) throw Error('文档数量超出上限。')
  const local = await Promise.all(
    files.map(async (path) => {
      const info = await stat(path)
      if (!info.isFile()) throw Error('只支持普通文件。')
      return {
        name: basename(path),
        size: info.size,
        arrayBuffer: async () => Uint8Array.from(await readFile(path)).buffer,
      }
    }),
  )
  const cat = index(local.length ? await parseFiles(local) : sample, chars ? 'chars' : 'words')
  const result = search(cat, query, options)
  if (json) {
    console.log(
      JSON.stringify(
        {
          query,
          options,
          mode: cat.mode,
          count: cat.docs.length,
          average: cat.average,
          terms: result.terms,
          visited: result.visited,
          hits: result.hits.map((hit) => ({
            ...hit,
            title: cat.docs[hit.id].title,
            length: cat.docs[hit.id].tokens.length,
          })),
        },
        null,
        2,
      ),
    )
  } else {
    console.log(
      `${result.hits.length} / ${cat.docs.length} 篇　·　${printable(result.terms.join(' / '))}`,
    )
    for (const hit of result.hits)
      console.log(
        `${hit.score.toFixed(3)}　D${String(hit.id + 1).padStart(3, '0')}　${printable(cat.docs[hit.id].title)}`,
      )
  }
}
main().catch((error) => {
  console.error(printable(error.message))
  process.exitCode = 1
})
