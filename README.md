# LexiScope

[下载 v0.1.0](https://github.com/MeguminBurst/lexiscope/releases/tag/v0.1.0)　·　下载单个 HTML 后可在本地浏览器离线打开。源码与预构建版本包含在 ZIP 文件中。

**本地全文检索与排序解释工具**　·　TypeScript　·　MIT

Search a private collection of UTF-8 documents locally, inspect positional postings, and see why each BM25 score changes as you tune its parameters. Includes a self-contained browser app and a dependency-free Node.js CLI.

![LexiScope 中的海岸观测手记与评分解释](docs/preview.jpg)

## 一分钟体验

双击打开 [dist/LexiScope.html](dist/LexiScope.html)。无需安装服务。示例文集包含 18 篇为本项目创作的虚构中英文手记。

1. 搜索「潮汐 海岸 声音」，在「任一词」与「全部词」之间切换。彩色词片上的数字表示整个文集中包含该词的文档数。
2. 点击「声音」查看倒排记录。每行包含文档号、出现次数和从 1 开始的词元序号，最多展示前 8 个位置。点行查看原文。
3. 在「评分解释」展开逐词计算过程。将 k₁ 调至 0，此时同一词出现一次和出现多次的得分相同。比较排名与箭头，再重置参数。
4. 换成 `night field` 试试英文。按 Ctrl+K 或 ⌘K 聚焦查询框。清空输入后按导入顺序浏览。

## 使用自己的文档

点击「导入文档」，选择或拖入一个或多个 UTF-8 编码的文件。TXT、MD、Markdown 每个文件算作一篇，以文件名作为标题。正文按纯文本处理，保留 Markdown 标记。JSON 文集需要是对象数组，可直接试用 [examples/journals.json](examples/journals.json)。

```json
[
  {"title":"码头录音","text":"晚班渡船离岸后，我们在海岸布下两支麦克风。"},
  {"title":"Field notes","text":"The field recorder is ready."}
]
```

文集只在当前页面内存中保存。导入成功才替换现有文集，失败或取消保留原内容。刷新、关闭或恢复示例会丢弃已导入内容。「导出报告」包含查询词、参数、文档标题、文档编号、长度和逐词得分，不含原始正文。分享前请检查标题和查询是否敏感。

**边界**　每次导入最多 500 篇、文件共 2 MB、180,000 个词元。每篇标题最多 180 个 UTF-16 单元，正文最多 100,000 个。每次查询最多 256 个 UTF-16 单元、32 个不同词。仅支持字面词项匹配，没有短语、同义词、词干或语义检索。浏览器需支持现代 JavaScript、Blob Worker 及 CSS color-mix。词语模式依赖 Intl.Segmenter，不同系统的分词词典可能不同。

## 命令行

在项目根目录使用 Node.js 24.14 或更高版本。预构建命令无需安装依赖。省略文件时使用内置文集。

```sh
node dist/lexiscope.mjs "潮汐 海岸 声音" --all
node dist/lexiscope.mjs "night field" --k1=0.8 --b=0.5 --json
node dist/lexiscope.mjs "海岸" --chars --all examples/journals.json
node dist/lexiscope.mjs "tide" --json examples/journals.json
```

`--chars` 切换到单字模式。`--all` 要求所有查询词都出现。多个文件按传入顺序处理，文件名以双连字符开头时先传 `--`。成功返回 0，包括零命中。文件、数据或参数错误返回 1。JSON 中的 id 从 0 开始，界面从 D001 开始。

## 如何定位一个得分

- `src/engine.ts` 对标题、换行、正文拼接后的字符串分词。词语模式使用中文词边界。单字模式逐个处理汉字，保留连续拉丁字母和数字。每个词再进行 Unicode NFKC 归一化和小写转换，保留原始偏移，供原文高亮使用。词语模式长行以 4096 个 UTF-16 单元分块，跨界词可能被拆开。
- 词典结构为 `Map<term, Posting[]>`。按文档顺序追加词元位置，文档内同一词的所有位置存于同一条记录。查询去重，读取有关词的倒排表，按文档累积词频。任一词取并集，全部词取交集。候选文档按分数降序排列，平局按原始文档顺序排列。
- 设 N 为文档数，DF 为含该词的文档数，TF 为当前文档内出现次数，L 为当前文档长度，avgL 为平均文长。标题和正文有相同权重。采用 [Lucene BM25Similarity 的平滑 IDF](https://lucene.apache.org/core/9_12_1/core/org/apache/lucene/search/similarities/BM25Similarity.html) 与默认参数 k₁ = 1.2、b = 0.75。词频项保留 k₁ + 1 因子。缺失词贡献恒为零。总分为各个不同查询词贡献之和。

```text
IDF = ln(1 + (N − DF + 0.5) / (DF + 0.5))
weight = TF × (k₁ + 1) / (TF + k₁ × (1 − b + b × L / avgL))
contribution = IDF × weight
```

- 索引空间与词元数呈线性关系。设 P 为本次查询访问的倒排记录数、C 为候选文档数、Q 为不同查询词数。评分与排序成本约为 O(P + C·Q + C log C)。导入和切换分词模式在 Worker 中建索引。查询、排序和高亮在主线程上完成。界面计时仅含本次检索，排除了绘制、默认排名比较和建索引时间。分数用于同一检索条件下的相对排序。

## 开发与验证

需要 Node.js 24.14+ 和本地 Chrome 或 Chromium。可设置环境变量 `CHROME_PATH` 指定可执行文件。

```sh
npm ci
npm run verify
npm run format:check
```

- `npm run build` 执行严格类型检查，使用 esbuild 打包浏览器版本和命令行。
- `npm test` 运行核心逻辑与 CLI 用例。独立校验器使用固定随机种子构造 240 组查询，逐篇扫描原始词数组，核对倒排索引检索的候选、得分与排序。
- `npm run test:browser` 在隔离、离线的 Chromium 中测试查询、分词、导入、导出、失败保护、移动端排版和非可信文本显示。临时截图写入 artifacts 目录。
- `npm run fmt` 格式化源码。CI 配置位于 `.github/workflows/check.yml`。

## 许可

[MIT](LICENSE) · LexiScope contributors
