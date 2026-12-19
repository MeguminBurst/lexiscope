// src/cli.ts
import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";

// src/engine.ts
var defaults = { k1: 1.2, b: 0.75, all: false };
var limits = {
  bytes: 2e6,
  docs: 500,
  title: 180,
  body: 1e5,
  tokens: 18e4,
  terms: 32,
  query: 256
};
var segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh-CN", { granularity: "word" }) : void 0;
var normalize = (s) => s.normalize("NFKC").toLowerCase();
function tokenize(text, mode = "words") {
  const tokens = [];
  function put(word, offset) {
    const term = normalize(word);
    if (/[\p{L}\p{N}]/u.test(term)) tokens.push({ term, start: offset, end: offset + word.length });
  }
  if (mode === "chars") {
    for (const match of text.matchAll(new RegExp("\\p{Script=Han}|(?:(?!\\p{Script=Han})[\\p{L}\\p{N}\\p{M}_])+", "gu")))
      put(match[0], match.index);
    return tokens;
  }
  if (!segmenter) throw Error("当前浏览器不支持词语分词，请切换为汉字模式。");
  for (let p = 0; p < text.length; ) {
    let end = Math.min(text.length, p + 4096);
    if (end < text.length) {
      const split = text.lastIndexOf("\n", end - 1);
      if (split >= p + 2048) end = split + 1;
      if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    for (const part of segmenter.segment(text.slice(p, end))) {
      if (part.isWordLike) put(part.segment, p + part.index);
    }
    p = end;
  }
  return tokens;
}
function validate(source) {
  if (!Array.isArray(source) || !source.length || source.length > limits.docs)
    throw Error("文集需要包含 1 到 500 篇文档。");
  let chars = 0;
  return source.map((raw, i) => {
    if (typeof raw?.title !== "string" || !raw.title.trim() || typeof raw?.text !== "string" || !raw.text.trim())
      throw Error(`第 ${i + 1} 篇缺少非空 title 或 text。`);
    if (raw.title.length > limits.title || raw.text.length > limits.body || /[\u0000]/.test(raw.text + raw.title))
      throw Error(`第 ${i + 1} 篇超长或包含空字节。标题最多 180，正文最多 100,000 个 UTF-16 单元。`);
    chars += raw.title.length + raw.text.length;
    if (chars > limits.bytes) throw Error("文集过大，请分批导入。");
    return { title: raw.title.trim(), text: raw.text };
  });
}
function index(source, mode = "words") {
  const dictionary = /* @__PURE__ */ new Map();
  let count = 0;
  const docs = validate(source).map((doc, id) => {
    const tokens = tokenize(doc.title + "\n" + doc.text, mode);
    count += tokens.length;
    if (count > limits.tokens) throw Error("词元总数超过 180,000，请缩小文集。");
    for (let n = 0; n < tokens.length; n++) {
      const key = tokens[n].term;
      let list = dictionary.get(key);
      if (!list) {
        list = [];
        dictionary.set(key, list);
      }
      let item = list.at(-1);
      if (item?.id !== id) {
        item = { id, positions: [] };
        list.push(item);
      }
      item.positions.push(n);
    }
    return { ...doc, tokens };
  });
  if (!count) throw Error("未发现可检索文字。");
  return { docs, dictionary, count, average: count / docs.length, mode };
}
function factor(term, tf, df, n, length, avg, opts) {
  const { k1, b } = opts;
  const idf = Math.log1p((n - df + 0.5) / (df + 0.5));
  const weight = tf === 0 ? 0 : tf * (k1 + 1) / (tf + k1 * (1 - b + b * length / avg));
  return { term, tf, df, idf, weight, score: idf * weight };
}
function search(cat, query, opts = defaults) {
  if (query.length > limits.query) throw Error("查询过长。");
  if (![opts.k1, opts.b].every(Number.isFinite) || opts.k1 < 0 || opts.k1 > 3 || opts.b < 0 || opts.b > 1)
    throw Error("参数超出范围。");
  const terms = [...new Set(tokenize(query, cat.mode).map((t) => t.term))];
  if (terms.length > limits.terms) throw Error("请将查询缩短到 32 个不同词以内。");
  if (!terms.length) {
    if (query.trim()) throw Error("请输入汉字、字母或数字。");
    return {
      terms,
      hits: cat.docs.map((_, id) => ({ id, score: 0, factors: [], matched: 0 })),
      visited: 0
    };
  }
  const candidates = /* @__PURE__ */ new Map();
  let visited = 0;
  for (const term of terms) {
    const postings = cat.dictionary.get(term) ?? [];
    visited += postings.length;
    for (const post of postings) {
      let row = candidates.get(post.id);
      if (!row) {
        row = /* @__PURE__ */ new Map();
        candidates.set(post.id, row);
      }
      row.set(term, post.positions.length);
    }
  }
  const hits = [];
  for (const [id, row] of candidates) {
    if (opts.all && row.size !== terms.length) continue;
    const factors = terms.map(
      (term) => factor(
        term,
        row.get(term) ?? 0,
        cat.dictionary.get(term)?.length ?? 0,
        cat.docs.length,
        cat.docs[id].tokens.length,
        cat.average,
        opts
      )
    );
    hits.push({ id, matched: row.size, factors, score: factors.reduce((sum, f) => sum + f.score, 0) });
  }
  hits.sort((a, b) => b.score - a.score || a.id - b.id);
  return { terms, hits, visited };
}

// src/import.ts
async function parseFiles(files) {
  if (!files.length || files.length > limits.docs || files.reduce((s, x) => s + x.size, 0) > limits.bytes)
    throw Error("最多导入 500 个文件，合计不超过 2 MB。");
  const docs = [];
  for (const f of files) {
    if (!/\.(md|txt|markdown|json)$/i.test(f.name))
      throw Error("只支持 UTF-8 编码的 TXT、Markdown 和 JSON。");
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
    } catch {
      throw Error("无法读取 " + f.name + "，请检查 UTF-8 编码。");
    }
    if (/\.json$/i.test(f.name)) {
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        throw Error(f.name + " 的 JSON 语法无效。");
      }
      docs.push(...validate(body));
    } else docs.push({ title: f.name.replace(/\.[^.]*$/, "") || f.name, text });
    if (docs.length > limits.docs) throw Error("一次最多导入 500 篇文档。");
  }
  return validate(docs);
}

// src/fixture.ts
var notes = [
  [
    "退潮以后，海岸有几种声音？",
    "我们在海岸布下三支麦克风，按潮汐记录声音。退潮时，石缝里的气泡声变得清楚。另一支麦克风收到了渔船归港的声音。下周将根据潮汐调整采样时间，补录清晨的海岸。"
  ],
  [
    "潮汐与石滩的节拍",
    "清晨六点半，风从海岸另一边吹来。潮汐改变了水线，也改变了碎石相互碰撞的节奏。把三天的声音排在一起，可以听到它们有时成串，有时沉默。"
  ],
  [
    "凌晨的海岸电台",
    "值班人把今晚的潮汐表读了两遍。旧收音机播出平静的声音，窗外正有两艘小船靠岸。节目最后是一段海岸的录音。"
  ],
  [
    "把潮汐画进日历",
    "一组学生做了本潮汐日历。每一页有两条曲线，分别描绘港池与外湾。记录同一天的潮汐，能帮助他们选择下一次出发的时间。"
  ],
  [
    "灯塔夜航日志",
    "夜航开始前，灯塔管理员检查了镜片上的雾气。甲板上的人核对潮汐表，看到第一束光时手表刚过九点。起雾后，灯塔只留下一个模糊的光点。"
  ],
  [
    "夜航的声音",
    "码头的夜航班次结束后，木栈桥还在轻轻摆动。我们收集缆绳摩擦的声音和灯塔下石阶积水滴落的声音，留作声音地图的开场。"
  ],
  [
    "一张会唱歌的地图",
    "孩子们沿海岸散步，把听到的声音写在纸上。芦苇的声音像翻书，雨棚的声音像一面小鼓。他们给每个声音画了不同形状的标记。"
  ],
  [
    "多雾天气的灯塔值守",
    "从高处向下看，海岸像一条若隐若现的弧线。灯塔外墙刚刷过白漆，楼梯间还有一点松节油的味道。"
  ],
  [
    "潮汐站的四只钟",
    "壁钟显示当地时间，电子钟记录仪器时钟。潮汐站还有一只停摆的旧钟，和一条刻在木板上的潮位刻度。"
  ],
  [
    "修复老码头的木凳",
    "志愿者从旧货市场找到了同样厚度的木板。长凳重新固定好后，等待渡船的乘客终于有地方休息。"
  ],
  [
    "夏季鸟类观察笔记",
    "盐沼里留下一串很深的脚印。我们按潮汐日历安排观察时间。小组沿海岸向北，来到背风的芦苇荡。刚举起望远镜，一只戴灰帽子的鸟飞向了远处的屋顶。"
  ],
  [
    "港池里的水下录音",
    "潜水麦克风放入水下三米，传回细小的敲击声。我们分不清声音来自码头支架，还是来自船底。春季潮汐变化大，第二次录音改在防波堤内侧。"
  ],
  [
    "Field Notes · 雾夜航标",
    "A night walk to the lighthouse. The field recorder picked up a ferry bell, two voices and a short burst of wind. 次日核对时间，录音与夜航日志的记录一致。"
  ],
  [
    "Harbor at night",
    "At night the ferry terminal is almost silent. A field recorder captures the rustle of paper tickets and a dock gate rolling shut. Each night leaves a different trace."
  ],
  [
    "Coastal field kit",
    "Keep the field cards dry. Write the tide, the time and the location on each card. Every field recorder has its own label and a small waterproof pouch."
  ],
  [
    "The last ferry",
    "We stayed on deck for the night crossing. A lighthouse flashed behind the ferry, briefly revealing the birds circling above it."
  ],
  [
    "录音手册 · Field recording",
    "录制海岸环境时，先记录日期、潮汐和天气。每次更换麦克风，重新校对设备编号。Field recording checklist: windscreen, spare cells, headphones and a pencil."
  ],
  [
    "海边的纸张工作坊",
    "我们用捡来的落叶压制封面，把旅途中收集的票根编成一本手册。蓝色纸张来自一家不再营业的海报印刷厂。"
  ]
];
var sample = notes.map(([title, text]) => ({ title, text }));

// src/cli.ts
var usage = [
  "LexiScope 0.1.0",
  "node dist/lexiscope.mjs QUERY [--all] [--chars] [--json] [--k1=1.2] [--b=0.75] [--] [FILE ...]",
  "Pass UTF-8 TXT, Markdown or JSON files. Without files, searches the example corpus."
].join("\n");
function numeric(s) {
  const v = s.slice(s.indexOf("=") + 1);
  if (!v.trim() || !Number.isFinite(Number(v))) throw Error("无效参数 " + s);
  return Number(v);
}
function printable(s) {
  return s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
}
async function main() {
  const [query, ...args] = process.argv.slice(2);
  if (query === void 0 || query === "--help") {
    console.log(usage);
    return;
  }
  const options = { ...defaults };
  const files = [];
  let chars = false, json = false, after = false;
  for (const arg of args) {
    if (after || !arg.startsWith("--")) files.push(arg);
    else if (arg === "--") after = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--chars") chars = true;
    else if (arg === "--json") json = true;
    else if (arg.startsWith("--k1=")) options.k1 = numeric(arg);
    else if (arg.startsWith("--b=")) options.b = numeric(arg);
    else throw Error("未识别的参数 " + arg);
  }
  if (files.length > limits.docs) throw Error("文档数量超出上限。");
  const local = await Promise.all(
    files.map(async (path) => {
      const info = await stat(path);
      if (!info.isFile()) throw Error("只支持普通文件。");
      return {
        name: basename(path),
        size: info.size,
        arrayBuffer: async () => Uint8Array.from(await readFile(path)).buffer
      };
    })
  );
  const cat = index(local.length ? await parseFiles(local) : sample, chars ? "chars" : "words");
  const result = search(cat, query, options);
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
            length: cat.docs[hit.id].tokens.length
          }))
        },
        null,
        2
      )
    );
  } else {
    console.log(
      `${result.hits.length} / ${cat.docs.length} 篇　·　${printable(result.terms.join(" / "))}`
    );
    for (const hit of result.hits)
      console.log(
        `${hit.score.toFixed(3)}　D${String(hit.id + 1).padStart(3, "0")}　${printable(cat.docs[hit.id].title)}`
      );
  }
}
main().catch((error) => {
  console.error(printable(error.message));
  process.exitCode = 1;
});
