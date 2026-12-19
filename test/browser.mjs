import { launch } from '../scripts/chrome.mjs'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
mkdirSync('artifacts', { recursive: true })
const browser = await launch()
try {
  const context = await browser.newContext({ offline: true, viewport: { width: 1430, height: 1050 } })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const errors = [],
    requests = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  const path = new URL('../dist/LexiScope.html', import.meta.url).href
  await page.goto(path)
  await page.waitForSelector('.item')
  await page.screenshot({ path: 'artifacts/desktop.png' })
  await page.screenshot({ path: 'artifacts/preview.jpg', quality: 89, type: 'jpeg' })
  const initial = Number(await page.innerText('#count'))
  assert.ok(initial >= 8)
  assert.equal(await page.locator('.term').count(), 3)
  await page.click('#all')
  assert.ok(Number(await page.innerText('#count')) < initial)
  await page.click('#any')
  await page.click('#next')
  await page.click('#prev')
  assert.equal(Number(await page.innerText('#count')), initial)
  const base = await page.innerText('.ring b')
  await page.locator('#k1').press('Home')
  assert.notEqual(await page.innerText('.ring b'), base)
  await page.click('#default')
  assert.equal(await page.innerText('.ring b'), base)
  await page.locator('.term').first().click()
  assert.equal(await page.inputValue('#word'), '潮汐')
  assert.ok((await page.locator('.postlist button').count()) >= 3)
  await page.locator('.postlist button').first().click()
  assert.ok(await page.locator('.body mark').count())
  await page.keyboard.press('Control+k')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'query')
  await page.fill('#query', 'noExactMatchingToken000')
  assert.equal(await page.innerText('#count'), '0')
  await page.fill('#query', '###')
  assert.ok(await page.locator('#report').isDisabled())
  await page.fill('#query', 'NIGHT')
  assert.ok(Number(await page.innerText('#count')) >= 3)
  await page.selectOption('#split', 'chars')
  await page.waitForSelector('#loader', { state: 'hidden' })
  assert.equal(await page.inputValue('#split'), 'chars')
  await page.fill('#query', '潮汐')
  assert.equal(await page.locator('.term').count(), 2)
  const files = async (list) => {
    await page.click('#upload')
    await page.setInputFiles(
      '#file',
      list.map(([name, s]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(s) })),
    )
    await page.waitForSelector('#loader', { state: 'hidden' })
  }
  const title = '<img src=bad onerror="window.pwned=1">'
  const secret = 'body is private'
  await files([
    ['manual.md', 'Find TORCH by title. ' + secret],
    ['first.txt', 'Three candles'],
    ['book.json', JSON.stringify([{ title, text: '<script>window.pwned=1</script> torch torch' }])],
  ])
  await page.waitForSelector('#kind:text("自定义")')
  assert.equal(await page.locator('.item').count(), 3)
  await page.fill('#query', 'torch')
  assert.equal(await page.innerText('#count'), '2')
  await page.locator('.item[data-id="2"]').click()
  assert.equal(await page.locator('.item img').count(), 0)
  assert.equal(await page.evaluate(() => window.pwned), undefined)
  const down = page.waitForEvent('download')
  await page.click('#report')
  const report = JSON.parse(readFileSync(await (await down).path(), 'utf8'))
  assert.equal(report.results.length, 2)
  assert.equal(report.settings.all, false)
  assert.ok(!JSON.stringify(report).includes(secret))
  await files([['bad.json', '[{}]']])
  await page.waitForSelector('#notice')
  assert.equal(await page.innerText('#count'), '2')
  await page.click('#reset')
  assert.equal(await page.innerText('#kind'), '示例文集')
  for (const width of [768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.reload()
    await page.waitForSelector('.item')
    if (width === 390) await page.screenshot({ path: 'artifacts/mobile.png' })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      'horizontal overflow at ' + width,
    )
    await page.locator('.item').first().click()
    assert.ok(await page.locator('#back').isVisible())
    await page.click('#back')
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log('Offline browser checks passed')
} finally {
  await browser.close()
}
