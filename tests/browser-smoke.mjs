import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const distRoot = resolve('dist')
const visualArtifacts = resolve('test-artifacts')
await mkdir(visualArtifacts, { recursive: true })

const basePath = '/salon-booking/'
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== basePath && !url.pathname.startsWith(basePath)) {
      response.writeHead(404).end('Not found')
      return
    }

    const relativePath = decodeURIComponent(url.pathname.slice(basePath.length))
    let filePath = resolve(distRoot, relativePath || 'index.html')
    if (filePath !== distRoot && !filePath.startsWith(distRoot + sep)) {
      response.writeHead(403).end('Forbidden')
      return
    }

    try {
      const fileInfo = await stat(filePath)
      if (!fileInfo.isFile()) filePath = resolve(distRoot, 'index.html')
    } catch {
      if (extname(relativePath)) {
        response.writeHead(404).end('Not found')
        return
      }
      filePath = resolve(distRoot, 'index.html')
    }

    response.writeHead(200, {
      'content-type': mimeTypes[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    response.end(await readFile(filePath))
  } catch (error) {
    response.writeHead(500).end(error instanceof Error ? error.message : 'Server error')
  }
})

await new Promise((resolveListen, rejectListen) => {
  server.once('error', rejectListen)
  server.listen(0, '127.0.0.1', resolveListen)
})
const address = server.address()
if (!address || typeof address === 'string') throw new Error('Could not resolve local browser-test server address')
const origin = 'http://127.0.0.1:' + address.port
const homeUrl = origin + basePath

const browser = await chromium.launch({ headless: true })
try {
  const pageErrors = []
  const failedRequests = []
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('requestfailed', request => failedRequests.push(request.url() + ' :: ' + (request.failure()?.errorText ?? 'unknown')))

  await page.goto(homeUrl, { waitUntil: 'networkidle' })
  await page.locator('.site-header').waitFor({ state: 'visible' })
  assert.equal(await page.locator('html').getAttribute('lang'), 'fa', 'document language must be Persian')
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl', 'document direction must be RTL')
  assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1, 'homepage must expose one primary heading')
  assert.ok((await page.locator('h1').innerText()).includes('استایل ساخته می‌شود'), 'current Shayan hero content should render')
  assert.ok(await page.locator('.service-grid .service-card').count() >= 1, 'service cards should render in the demo build')
  assert.ok((await page.locator('.contact-strip').innerText()).includes('نامجو'), 'contact section should render the restored studio address')
  assert.ok(await page.locator('.site-footer').isVisible(), 'public footer should render')
  console.log('[browser] current homepage, RTL document, services, contact and footer passed')

  const desktopShot = page.screenshot({ path: resolve(visualArtifacts, 'desktop-homepage.png'), fullPage: true })
  await desktopShot

  for (const width of [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 960 })
    const metrics = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }))
    assert.ok(metrics.document <= metrics.viewport + 1, 'horizontal overflow at ' + width + 'px: ' + JSON.stringify(metrics))
    assert.ok(metrics.body <= metrics.viewport + 1, 'body overflow at ' + width + 'px: ' + JSON.stringify(metrics))
  }
  console.log('[browser] responsive viewport matrix passed')

  await page.setViewportSize({ width: 390, height: 844 })
  const navToggle = page.locator('.menu-toggle')
  if (await navToggle.isVisible()) {
    await navToggle.click()
    assert.ok(await page.locator('.main-nav').evaluate(element => element.classList.contains('is-open')),
      'mobile navigation should open when the menu control is activated')
    await navToggle.click()
    assert.ok(!(await page.locator('.main-nav').evaluate(element => element.classList.contains('is-open'))),
      'mobile navigation should close when the menu control is activated again')
  }

  await page.locator('.header-actions .header-book').first().click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor({ state: 'visible' })
  assert.ok(await dialog.locator('.booking-service-option').count() >= 1, 'booking wizard should present service choices')
  await dialog.locator('.booking-service-option').first().click()
  assert.ok(await dialog.locator('.booking-service-option.is-selected').count() === 1,
    'booking wizard should mark the selected service')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  console.log('[browser] mobile navigation and booking wizard interactions passed')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: resolve(visualArtifacts, 'mobile-homepage.png'), fullPage: true })
  assert.deepEqual(pageErrors, [], 'homepage should not throw browser runtime errors')
  assert.deepEqual(failedRequests, [], 'homepage should not emit failed browser requests')
  await context.close()
} finally {
  await browser.close()
  await new Promise(resolveClose => server.close(resolveClose))
}

console.log('PASS: responsive homepage, RTL semantics, public booking entry and current UI smoke checks.')
