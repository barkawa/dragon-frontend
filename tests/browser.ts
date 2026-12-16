import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'
import assert from 'node:assert/strict'

const files = process.argv.slice(2)
assert(files.length, 'Supply at least one network file')
const server = process.env.DEV
  ? await (
      await createServer({ server: { host: '127.0.0.1' }, optimizeDeps: { force: true } })
    ).listen()
  : await preview({ preview: { host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
})
try {
  const page = await browser.newPage({ viewport: { width: 1250, height: 800 } })
  const errors: unknown[] = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => {
    errors.push(e)
    console.error(e)
  })

  const url = server.resolvedUrls!.local[0]
  page.on('request', (req) => {
    if (!req.url().startsWith(url)) errors.push(req.url())
  })
  await page.goto(url)
  await page.locator('canvas').first().waitFor()
  const gene = page.locator('#gene')
  const picker = page.locator('input[type=file]')
  const summary = page.locator('.summary')
  const recenter = page.getByRole('button', { name: 'Re-center' })
  const probes = page.getByRole('button', { name: 'Show meth. probes' })

  async function checkNodeMenu() {
    // At depth zero the only node sits at the center of the canvas.
    const box = await page.locator('.canvas').boundingBox()
    assert(box)
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const methylation = (await page.locator('.search small').innerText()) === 'Methylation'
    const symbol = await gene.inputValue()
    await page.mouse.click(x, y)
    await recenter.waitFor()
    assert.equal(await probes.count(), methylation ? 1 : 0)
    await page.keyboard.press('Escape')
    await recenter.waitFor({ state: 'hidden' })

    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 110, y, { steps: 10 })
    await page.mouse.up()
    assert.equal(await recenter.count(), 0)
    await page.mouse.click(x + 110, y)
    await recenter.waitFor()

    if (methylation) {
      await probes.click()
      const dialog = page.getByRole('dialog')
      await dialog.waitFor()
      assert.equal(await recenter.count(), 0)
      await dialog.getByText('Loading methylation probes…').waitFor({ state: 'hidden' })
      assert.equal(await dialog.getByText(/Could not load/).count(), 0)
      if (symbol === 'TP53')
        await dialog.getByRole('img', { name: 'chr17 position (Mb, hg38)' }).waitFor()
      if (process.env.SHOTS) await dialog.screenshot({ path: '/tmp/probes.png' })
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await gene.inputValue(), symbol)
      // The moved node must still be at the drop position.
      await page.mouse.click(x + 110, y)
      await recenter.waitFor()
    }

    await recenter.click()
    await summary.waitFor()
    await page.mouse.click(x, y)
    await recenter.waitFor()
    await page.mouse.click(10, 10)
    await recenter.waitFor({ state: 'hidden' })
  }
  assert(await gene.isDisabled())
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/empty.png' })
  // Sample renderer RSS on Linux, including the dedicated worker.
  const cdp = await browser.newBrowserCDPSession()
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const renderers = processInfo.filter((p) => p.type === 'renderer')
  function rss() {
    let kb = 0
    if (process.platform === 'linux') {
      for (const renderer of renderers) {
        try {
          const status = readFileSync('/proc/' + renderer.id + '/status', 'utf8')
          kb += Number(status.match(/VmRSS:\s+(\d+)/)?.[1] ?? 0)
        } catch {
          /* Chromium may have released a spare renderer. */
        }
      }
    }
    return Math.round(kb / 1024)
  }
  const baseline = rss()
  for (const file of files) {
    let peak = 0
    const sample = setInterval(() => (peak = Math.max(peak, rss() - baseline)), 50)
    sample.unref()
    const start = Date.now()
    await picker.setInputFiles(file)

    if (process.env.SHOTS) await page.screenshot({ path: '/tmp/loading.png' })
    await page.waitForFunction(
      () => document.querySelector('#percentile:enabled') || document.querySelector('.error'),
    )
    assert.equal(await page.locator('.error').count(), 0)
    console.log(file, Date.now() - start, 'ms load')
    const navigation = page.getByRole('navigation', { name: 'Neighborhoods' })
    const empty = page.getByText('No matching neighborhoods')
    await navigation.or(empty).waitFor()
    const percentile = page.getByRole('spinbutton', {
      name: 'Absolute partial correlation percentile',
    })
    assert.equal(await percentile.inputValue(), '95')
    if (await navigation.count()) {
      if (process.env.SHOTS) await page.screenshot({ path: '/tmp/neighborhood.png' })
      const previous = page.getByLabel('Previous neighborhood')
      const next = page.getByLabel('Next neighborhood')
      assert(await previous.isDisabled())
      if (await next.isEnabled()) {
        await next.click()
        await navigation.getByText(/^2 \/ /).waitFor()
        const title = await navigation.locator('strong').innerText()
        await page.getByRole('button', { name: 'Gene', exact: true }).click()
        await gene.waitFor()
        await page.getByRole('button', { name: 'Neighborhood', exact: true }).click()
        await navigation.getByText(/^2 \/ /).waitFor()
        assert.equal(await navigation.locator('strong').innerText(), title)
        await previous.click()
        await navigation.getByText(/^1 \/ /).waitFor()
      }
    }
    await percentile.press('ArrowUp')
    assert.equal(await percentile.inputValue(), '95.1')
    await percentile.press('ArrowDown')
    assert.equal(await percentile.inputValue(), '95')
    const invalidPercentile = page.getByText('Enter a percentile between 0 and 100.')
    for (const value of ['', '-1', '101']) {
      await percentile.fill(value)
      await invalidPercentile.waitFor()
    }
    await percentile.fill('0')
    await invalidPercentile.waitFor({ state: 'hidden' })
    await percentile.fill('100')
    await navigation.or(empty).waitFor()
    const cutoff = page.locator('#cutoff')
    assert.equal(await cutoff.inputValue(), '0.05')
    await cutoff.press('ArrowUp')
    assert.equal(await cutoff.inputValue(), '0.055')
    await navigation.or(empty).waitFor()
    assert.equal(await percentile.inputValue(), '100')
    await page.getByRole('button', { name: 'Gene', exact: true }).click()
    await gene.waitFor()
    assert.equal(await percentile.count(), 0)
    await cutoff.press('ArrowDown')
    assert.equal(await cutoff.inputValue(), '0.05')
    await gene.click()
    await gene.fill('znf133')
    if (!(await page.getByRole('option').count())) await gene.fill('')
    const choice = page.getByRole('option').first()
    const name = await choice.textContent()
    const picked = Date.now()
    await choice.click()
    await summary.waitFor()
    console.log(name, await summary.innerText(), Date.now() - picked, 'ms select')
    await page.getByLabel('Increase depth').click()
    await summary.waitFor()
    console.log('Depth 2', await summary.innerText())
    if (process.env.SHOTS) await page.screenshot({ path: '/tmp/graph.png' })
    await page.getByLabel('Zoom in').click()
    await page.getByLabel('Zoom out').click()
    await page.getByLabel('Fit graph').click()
    await page.locator('#depth').fill('0')
    await summary.waitFor()
    assert.match(await summary.innerText(), /1 feature · 0 connections/)
    await checkNodeMenu()
    await gene.click()
    await gene.fill('tp53')
    const methylation = page.getByRole('option').filter({ hasText: 'Methylation' }).first()
    if (await methylation.count()) {
      await methylation.click()
      await summary.waitFor()
      assert.equal(await page.locator('.search small').innerText(), 'Methylation')
      await checkNodeMenu()
    } else await gene.press('Escape')

    if (process.env.SHOTS) {
      await page.locator('#depth').fill('1')
      await summary.waitFor()
      await page.screenshot({ path: '/tmp/methylation.png' })
      await page.locator('#depth').fill('0')
      await summary.waitFor()
    }
    await page.locator('#cutoff').fill('1')
    await summary.waitFor()
    await page.locator('#depth').fill('1')
    await page.locator('.notice').waitFor()
    clearInterval(sample)
    if (baseline) console.log(peak, 'MiB peak renderer RSS increase')
  }
  await picker.setInputFiles({
    name: 'invalid.parquet',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('bad'),
  })
  await page.locator('.error').waitFor()
  assert(await gene.isEnabled())
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
