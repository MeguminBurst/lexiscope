import {
  defaults,
  index,
  search,
  normalize,
  type Catalog,
  type Split,
  type Source,
  type Hit,
  type Search,
  type Entry,
} from './engine.ts'
import { parseFiles } from './import.ts'
import { sample, examples } from './fixture.ts'
declare const WORKER: string
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const idOf = (id: number) => 'D' + String(id + 1).padStart(3, '0')
const fixed = (x: number) => x.toFixed(3)
const format = (x: number) => x.toLocaleString('en-US')
const fill = ['#405ad8', '#068577', '#c16425', '#a04aa8', '#9a6a14', '#347885']
const tint = (i: number) => '--ink:' + fill[i % fill.length]
const input = $<HTMLInputElement>('query'),
  k1 = $<HTMLInputElement>('k1'),
  b = $<HTMLInputElement>('b'),
  split = $<HTMLSelectElement>('split')
const sheet = $<HTMLDialogElement>('sheet'),
  loader = $<HTMLDialogElement>('loader')
let catalog = index(sample, typeof Intl.Segmenter === 'function' ? 'words' : 'chars'),
  demo = true
let settings = { ...defaults },
  result: Search,
  sel = -1,
  tab = 'score',
  word = '',
  page = 0,
  previous = new Map<number, number>()
let timer = 0,
  failed = '',
  duration = 0,
  job: Worker | undefined,
  jobId = 0,
  lastQuery = ''
const pageSize = 6
function alertUser(msg: string) {
  $('notice').textContent = msg
  $('notice').hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => ($('notice').hidden = true), 5600)
}
function save(filename: string, value: unknown) {
  const href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(href), 3000)
}
function mark(doc: Entry, area: 'title' | 'body' | 'snippet') {
  const original = doc.title + '\n' + doc.text,
    offset = doc.title.length + 1
  const wanted = new Set(result.terms)
  const matched = doc.tokens.filter((t) => wanted.has(t.term))
  let start = area === 'title' ? 0 : offset,
    end = area === 'title' ? doc.title.length : original.length
  if (area === 'snippet') {
    const first = matched.find((t) => t.start >= offset)?.start ?? offset
    start = Math.max(offset, first - 28)
    end = Math.min(original.length, start + 115)
    if (/[\uDC00-\uDFFF]/.test(original[start])) start--
    if (/[\uD800-\uDBFF]/.test(original[end - 1])) end++
  }
  let cursor = start,
    html = area === 'snippet' && start > offset ? '…' : ''
  for (const t of matched) {
    if (t.start >= end) break
    if (t.end <= start) continue
    const idx = result.terms.indexOf(t.term)
    html +=
      esc(original.slice(cursor, Math.max(t.start, cursor))) +
      `<mark style="${tint(idx)}">${esc(original.slice(Math.max(t.start, cursor), Math.min(end, t.end)))}</mark>`
    cursor = Math.min(t.end, end)
  }
  return (
    html + esc(original.slice(cursor, end)) + (area === 'snippet' && end !== original.length ? '…' : '')
  )
}
function item(hit: Hit, i: number) {
  const doc = catalog.docs[hit.id]
  const diff = (previous.get(hit.id) ?? i) - i
  return `<button class="item" data-id="${hit.id}" aria-current="${sel === hit.id}">
 <span class="meta"><small>${idOf(hit.id)}</small> · ${format(doc.tokens.length)} 词元 ${result.terms.length ? ' · 命中 ' + hit.matched + ' / ' + result.terms.length + ' 词' : ''}
 <span class="push"></span>${diff ? '<em class="' + (diff > 0 ? 'up' : 'down') + '">' + (diff > 0 ? '↑' : '↓') + Math.abs(diff) + '</em>' : ''}
 <code>${result.terms.length ? fixed(hit.score) : ''}</code></span>
 <strong>${mark(doc, 'title')}</strong><span class="snippet">${mark(doc, 'snippet')}</span></button>`
}
function list() {
  const { terms, hits } = result
  $('count').textContent = String(hits.length)
  $('state').textContent = failed || '当前匹配 ' + hits.length + ' 篇文档。'
  $('perf').textContent = failed
    ? '查询无效'
    : terms.length
      ? 'BM25　↓　' + duration.toFixed(2) + ' ms'
      : '按文档顺序'
  $('terms').innerHTML =
    terms
      .map(
        (s, i) =>
          `<button class="term" data-word="${i}" style="${tint(i)}" title="查看包含该词的文档"><i></i>${esc(s)} <b>${catalog.dictionary.get(s)?.length ?? 0}</b></button>`,
      )
      .join('') + (terms.length ? '<span>点击词语查看索引</span>' : '')
  $('terms')
    .querySelectorAll('button')
    .forEach((button, i) => (button.onclick = () => openIndex(terms[i])))
  const begin = page * pageSize
  $('list').innerHTML = hits.length
    ? hits
        .slice(begin, begin + pageSize)
        .map((hit, i) => item(hit, i + begin))
        .join('')
    : `<div class="empty"><h3>${esc(failed || '没有匹配的文档')}</h3><p>${settings.all ? '可切换到「任一词」，或' : ''}试试减少查询词，换成单字分词。</p></div>`
  $('list')
    .querySelectorAll('button')
    .forEach(
      (button) =>
        (button.onclick = () => {
          sel = Number(button.dataset.id)
          $('list')
            .querySelectorAll('button')
            .forEach((b) => b.setAttribute('aria-current', String(b === button)))
          if (tab !== 'source') tab = 'score'
          inspect()
          reveal()
        }),
    )
  const pages = Math.ceil(hits.length / pageSize)
  $('pagination').innerHTML =
    pages > 1
      ? `<button id="prev" ${!page ? 'disabled' : ''}>← 上一页</button>${page + 1} / ${pages}<button id="next" ${page + 1 === pages ? 'disabled' : ''}>下一页 →</button>`
      : ''
  if (pages > 1)
    for (const [n, k] of ['prev', 'next'].entries())
      $(k).onclick = () => {
        page += 2 * n - 1
        sel = hits[page * pageSize].id
        list()
        inspect()
        $('count').scrollIntoView({ block: 'center' })
      }
}
function reveal() {
  if (innerWidth <= 840) $('inspector').scrollIntoView({ block: 'start' })
}
function openIndex(term: string) {
  word = term
  tab = 'posting'
  inspect()
  reveal()
}
function inspectorScore(hit: Hit, doc: Entry) {
  const parts = hit.factors
  if (!parts.length) return '<div class="empty">输入查询词后可查看评分。</div>'
  let current = 0
  const stops = parts.map((f, i) => {
    const previous = current
    current += (f.score / hit.score) * 100
    return fill[i % fill.length] + ' ' + previous + '% ' + current + '%'
  })
  return `<div class="scorehead"><div class="ring" style="background:conic-gradient(${stops.join(',')})"><div><b>${fixed(hit.score)}</b><small>BM25</small></div></div>
 <div class="caption"><small>${idOf(hit.id)}　·　排名 ${result.hits.indexOf(hit) + 1} / ${result.hits.length}</small>
 <strong>${esc(doc.title)}</strong><p>文长 ${format(doc.tokens.length)} · 平均 ${catalog.average.toFixed(1)}</p></div></div>
 <div class="factors"><div class="factor labels"><span>查询词</span><span>TF</span><span>DF</span><span>IDF</span><span>得分</span></div>
 ${parts.map((f, i) => `<button class="factor" style="${tint(i)}" title="查看 ${esc(f.term)} 的倒排记录"><span><i></i>${esc(f.term)}</span><span>${f.tf}</span><span>${f.df}</span><span>${fixed(f.idf)}</span><b>${fixed(f.score)}</b></button>`).join('')}</div>
 <details><summary>查看逐词计算过程</summary>
 <p>读取了 ${format(result.visited)} 条倒排记录，词频 TF 按文档长度调整后乘以 IDF。各项相加就是总分。显示值已四舍五入。</p>
 ${parts.map((f) => `<div class="calc">${esc(f.term)}　${fixed(f.idf)} × ${fixed(f.weight)} = ${fixed(f.score)}</div>`).join('')}
 </details>`
}
function inspect() {
  document
    .querySelectorAll<HTMLButtonElement>('[data-tab]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)))
  $('controls').hidden = tab !== 'score'
  const block = $('explain'),
    hit = result.hits.find((x) => x.id === sel),
    doc = catalog.docs[sel]
  if (tab === 'posting') {
    block.innerHTML = `<div class="posthead"><label for="word">词典检索</label><input type="search" id="word" placeholder="输入完整词元…" maxlength="256"><div id="neighbors"></div></div><div id="postings"></div>`
    const node = $<HTMLInputElement>('word')
    node.value = word
    node.oninput = () => {
      word = normalize(node.value.trim())
      posting()
    }
    posting()
  } else if (!doc) {
    block.innerHTML = '<div class="empty">选中一篇文档查看详情。</div>'
  } else if (tab === 'source') {
    block.innerHTML = `<div class="source"><small>${idOf(sel)}　·　${format(doc.tokens.length)} 词元</small><h3>${mark(doc, 'title')}</h3><div class="body">${mark(doc, 'body')}</div></div>`
  } else if (hit) {
    block.innerHTML = inspectorScore(hit, doc)
    block
      .querySelectorAll('button.factor')
      .forEach((button, i) => button.addEventListener('click', () => openIndex(result.terms[i])))
  } else block.innerHTML = '<div class="empty">所选文档不在当前结果中。点选一条检索结果查看评分。</div>'
}
function posting() {
  const matches: string[] = []
  for (const term of catalog.dictionary.keys()) {
    if (term !== word && term.startsWith(word) && term.length <= 256) matches.push(term)
    if (matches.length === 5) break
  }
  $('neighbors').innerHTML = matches.map((t) => '<button>' + esc(t) + '</button>').join('')
  $('neighbors')
    .querySelectorAll('button')
    .forEach((b, i) => (b.onclick = () => openIndex(matches[i])))
  const rows = catalog.dictionary.get(word) ?? []
  const total = rows.reduce((s, r) => s + r.positions.length, 0)
  $('postings').innerHTML =
    `<h3>${esc(word) || '请选择一个词元'}</h3><p>${rows.length} 篇文档 · ${format(total)} 次出现　/　下方列出词元序号</p>
 <div class="postlist">${rows
   .map((r) => {
     const sample =
       r.positions
         .slice(0, 8)
         .map((p) => p + 1)
         .join(', ') + (r.positions.length > 8 ? '…' : '')
     return `<button><span>${idOf(r.id)}　${esc(catalog.docs[r.id].title)}</span><small>TF ${r.positions.length}　[${sample}]</small></button>`
   })
   .join('')}</div>`
  $('postings')
    .querySelectorAll('button')
    .forEach(
      (button, i) =>
        (button.onclick = () => {
          sel = rows[i].id
          const rank = result.hits.findIndex((x) => x.id === sel)
          if (rank >= 0) page = Math.floor(rank / pageSize)
          tab = 'source'
          list()
          inspect()
        }),
    )
}
function run(reset = true) {
  lastQuery = input.value
  failed = ''
  const start = performance.now()
  try {
    result = search(catalog, lastQuery, settings)
  } catch (error) {
    failed = (error as Error).message
    result = { hits: [], terms: [], visited: 0 }
  }
  duration = performance.now() - start
  previous = new Map()
  if (!failed && (settings.k1 !== defaults.k1 || settings.b !== defaults.b)) {
    search(catalog, lastQuery, { ...defaults, all: settings.all }).hits.forEach((x, i) =>
      previous.set(x.id, i),
    )
  }
  if (reset) {
    sel = result.hits[0]?.id ?? -1
    page = 0
    word = result.terms[0] ?? ''
    tab = lastQuery.trim() ? 'score' : 'source'
  } else {
    const at = result.hits.findIndex((x) => x.id === sel)
    if (at >= 0) page = Math.floor(at / pageSize)
  }
  $('report').toggleAttribute('disabled', !!failed)
  $('any').setAttribute('aria-pressed', String(!settings.all))
  $('all').setAttribute('aria-pressed', String(settings.all))
  $('kVal').textContent = settings.k1.toFixed(2)
  $('bVal').textContent = settings.b.toFixed(2)
  list()
  inspect()
}
function collection(replaced: boolean) {
  $('name').textContent = demo ? '海岸观测手记' : '我的本地文集'
  $('kind').textContent = demo ? '示例文集' : '自定义'
  $('reset').hidden = demo
  $('numbers').innerHTML =
    `<b>${format(catalog.docs.length)}</b> 篇文档 <b>${format(catalog.count)}</b> 词元 <b>${format(catalog.dictionary.size)}</b> 词典条目`
  split.value = catalog.mode
  const suggested = demo
    ? examples
    : [...catalog.dictionary.keys()].filter((t) => t.length <= 15).slice(0, 3)
  $('examples').innerHTML = suggested.map((s) => '<button>' + esc(s) + '</button>').join('')
  $('examples')
    .querySelectorAll('button')
    .forEach(
      (button, i) =>
        (button.onclick = () => {
          input.value = suggested[i]
          run()
        }),
    )
  if (replaced) {
    input.value = demo ? examples[0] : ''
    settings = { ...defaults }
    k1.value = String(settings.k1)
    b.value = String(settings.b)
  }
  run()
}
function finish() {
  job?.terminate()
  job = undefined
  if (loader.open) loader.close()
  split.value = catalog.mode
}
async function rebuild(mode: Split, files?: File[]) {
  const request = ++jobId
  finish()
  sheet.close()
  loader.showModal()
  try {
    const source: Source[] = files
      ? await parseFiles(files)
      : catalog.docs.map(({ title, text }) => ({ title, text }))
    if (request !== jobId) return
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))
    try {
      job = new Worker(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    job.onmessage = (ev) => {
      if (request !== jobId) return
      finish()
      if (ev.data.error) {
        alertUser(ev.data.error)
        return
      }
      catalog = ev.data.catalog
      if (files) demo = false
      collection(!!files)
    }
    job.onerror = () => {
      if (request === jobId) {
        finish()
        alertUser('无法建立索引。请换用支持本地 Worker 的浏览器。')
      }
    }
    job.postMessage({ source, mode })
  } catch (error) {
    if (request === jobId) {
      finish()
      alertUser((error as Error).message)
    }
  }
}
$('cancel').onclick = () => {
  jobId++
  finish()
}
loader.oncancel = () => {
  jobId++
  finish()
}
split.onchange = () => void rebuild(split.value as Split)
$('help').onclick = () => $<HTMLDialogElement>('guide').showModal()
$('upload').onclick = () => sheet.showModal()
document
  .querySelectorAll<HTMLButtonElement>('.close')
  .forEach((b) => (b.onclick = () => b.closest('dialog')!.close()))
const file = $<HTMLInputElement>('file')
$('drop').onclick = () => file.click()
file.onchange = () => {
  if (file.files?.length) void rebuild(catalog.mode, [...file.files])
  file.value = ''
}
$('drop').ondragover = (ev) => ev.preventDefault()
$('drop').ondrop = (ev) => {
  ev.preventDefault()
  if (ev.dataTransfer?.files.length) void rebuild(catalog.mode, [...ev.dataTransfer.files])
}
$('template').onclick = () => save('lexiscope-sample.json', sample)
$('reset').onclick = () => {
  catalog = index(sample, catalog.mode)
  demo = true
  collection(true)
}
$('report').onclick = () =>
  save('lexiscope-report.json', {
    format: 'lexiscope/1',
    query: lastQuery,
    mode: catalog.mode,
    settings,
    terms: result.terms,
    docs: catalog.docs.length,
    words: catalog.count,
    average: catalog.average,
    postingsVisited: result.visited,
    results: result.hits.map((hit, i) => ({
      ...hit,
      rank: i + 1,
      title: catalog.docs[hit.id].title,
      length: catalog.docs[hit.id].tokens.length,
      id: idOf(hit.id),
    })),
  })
$('any').onclick = () => {
  settings.all = false
  run()
}
$('all').onclick = () => {
  settings.all = true
  run()
}
k1.oninput = b.oninput = () => {
  settings.k1 = Number(k1.value)
  settings.b = Number(b.value)
  run(false)
}
$('default').onclick = () => {
  k1.value = String(defaults.k1)
  b.value = String(defaults.b)
  settings = { ...defaults, all: settings.all }
  run(false)
}
input.oninput = () => run()
document.onkeydown = (ev) => {
  if (document.querySelector('dialog[open]')) return
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
    ev.preventDefault()
    input.focus()
    input.select()
  }
}
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(
  (button) =>
    (button.onclick = () => {
      tab = button.dataset.tab!
      inspect()
    }),
)
$('back').onclick = () => $('count').scrollIntoView({ block: 'center' })
$('waves').innerHTML = Array.from(
  { length: 22 },
  (_, i) =>
    `<path d="M 0 ${105 + i * 5} C 100 ${125 + i * 2} 145 ${-35 + i * 6} 299 ${25 + i * 5} S 460 ${105 + i * 8} 540 ${i * 6}" fill="none" stroke="currentColor" stroke-width="1.2"/>`,
).join('')
collection(true)
