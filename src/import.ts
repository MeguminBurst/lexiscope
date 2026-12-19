import { limits, validate, type Source } from './engine.ts'
export type LocalFile = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }
export async function parseFiles(files: LocalFile[]): Promise<Source[]> {
  if (
    !files.length ||
    files.length > limits.docs ||
    files.reduce((s, x) => s + x.size, 0) > limits.bytes
  )
    throw Error('最多导入 500 个文件，合计不超过 2 MB。')
  const docs: Source[] = []
  for (const f of files) {
    if (!/\.(md|txt|markdown|json)$/i.test(f.name))
      throw Error('只支持 UTF-8 编码的 TXT、Markdown 和 JSON。')
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
    } catch {
      throw Error('无法读取 ' + f.name + '，请检查 UTF-8 编码。')
    }
    if (/\.json$/i.test(f.name)) {
      let body: unknown
      try {
        body = JSON.parse(text)
      } catch {
        throw Error(f.name + ' 的 JSON 语法无效。')
      }
      docs.push(...validate(body))
    } else docs.push({ title: f.name.replace(/\.[^.]*$/, '') || f.name, text })
    if (docs.length > limits.docs) throw Error('一次最多导入 500 篇文档。')
  }
  return validate(docs)
}
