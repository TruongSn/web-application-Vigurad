// SMISHX_BACKEND_TEST_ONLY — P9 two-layer Scanner, run against the fake backend. Nothing here is a real model result.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:5174', viewport: { width: 1280, height: 900 } })
const MOCK = 'http://127.0.0.1:8765'
const shots = '../tmp/p9-screens'
const simple = (page: Page) => page.getByTestId('simple-scanner')
const verdict = (page: Page) => page.getByTestId('simple-verdict')
const field = (page: Page) => page.getByRole('textbox', { name: 'Your message' })
const check = (page: Page) => page.getByRole('button', { name: 'Check this message', exact: true })
const toggle = (page: Page) => page.getByRole('button', { name: 'Technical details (for researchers)' })
const jargon = /verdict|phishing_or_spam|engine|provenance|trace|whois|json|token|model|quota|smishx|compare/i

async function open(page: Page) {
  await expect.poll(async () => {
    const body = await (await page.request.get('http://127.0.0.1:8001/api/v1/engines')).json()
    return body.engines.find((engine: { engine_id: string }) => engine.engine_id === 'smishx-agent')?.ready
  }).toBe(true)
  await page.goto('/scanner')
  await expect(check(page)).toHaveAttribute('aria-disabled', 'false')
}
async function run(page: Page, scenario: string) {
  await field(page).fill(`TEST ONLY [scenario:${scenario}] Your parcel is held, visit https://dik.si/postal`)
  await check(page).click()
}
type Job = { status: string; prediction: { label: string } | null; provenance: { source: string } | null }
async function reshape(page: Page, change: (job: Job) => void) {
  await page.route('**/api/v1/analyses/*', async route => {
    if (route.request().method() !== 'GET') { await route.continue(); return }
    const response = await route.fetch()
    const body: Job = await response.json()
    if (body.status === 'completed' || body.status === 'partial') change(body)
    await route.fulfill({ response, json: body })
  })
}
test.afterEach(async ({ request }) => { await request.post(`${MOCK}/__admin/mode/online`) })

test('plain layer by default; technical layer opens and closes with the keyboard and keeps the result', async ({ page }) => {
  await open(page)
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId('model-picker')).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(0)
  await run(page, 'completed')
  await expect(verdict(page)).toBeVisible()
  await toggle(page).focus()
  await page.keyboard.press('Enter')
  const back = page.getByRole('button', { name: 'Back to simple view' })
  await expect(back).toBeFocused()
  await expect(back).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('model-picker')).toBeVisible()
  await expect(page.getByTestId('provenance')).toContainText('Not comparable to the paper.')
  await expect(page.getByRole('button', { name: /Execution trace/ })).toBeVisible()
  await expect(simple(page)).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(verdict(page)).toBeVisible()
})

test('an untouched technical view opens on Quick as before', async ({ page }) => {
  await open(page)
  await toggle(page).click()
  await expect(page.getByRole('tab', { name: 'Quick', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('loading steps are plain words, ticked only when reported, with no timings', async ({ page }) => {
  await open(page)
  await run(page, 'hold_running')
  const steps = page.getByTestId('simple-progress').locator('li')
  await expect(steps).toHaveText([/Reading your message\s*Done/, /Checking the link\s*Done/, /website can be trusted\s*Checking now/, /Writing the explanation\s*Waiting/])
  await expect(page.getByTestId('simple-progress')).toContainText('Please keep this page open.')
  expect(await simple(page).innerText()).not.toMatch(/\d+\s*(ms|s)\b|Elapsed/)
  expect(await simple(page).innerText()).not.toMatch(jargon)
  await page.screenshot({ path: `${shots}/running-1280.png`, fullPage: true })
  await page.getByRole('button', { name: 'Stop checking' }).click()
  await expect(verdict(page)).toContainText('You stopped the check')
})

test('danger result: short reason, three verb-first tips, plain source label, no jargon', async ({ page }) => {
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'danger')
  await expect(verdict(page).getByRole('heading')).toHaveText('This may be a scam message')
  await expect(page.getByTestId('simple-reason')).toContainText('3-day-old domain')
  await expect(page.getByTestId('simple-advice').locator('li')).toHaveText([/^Do not click/, /^Do not tell/, /^Call /])
  await expect(page.getByTestId('simple-source')).toHaveText('Result from the analysis service')
  const label = page.getByTestId('simple-source-label')
  await expect(label).toHaveText('Live check')
  await expect(label.locator('svg')).toHaveCount(1)
  expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16)
  await expect(toggle(page)).toBeVisible()
  expect(await simple(page).innerText()).not.toMatch(jargon)
  await expect(simple(page).locator('a, img, iframe')).toHaveCount(0)
})

test('legitimate is green only when every check ran; a recorded result says it is saved', async ({ page }) => {
  await reshape(page, job => { job.prediction!.label = 'legitimate'; job.provenance!.source = 'recorded' })
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'safe')
  await expect(verdict(page)).toContainText('We found no clear signs of a scam')
  await expect(page.getByTestId('simple-source')).toHaveText('Saved example, not a new check')
  await expect(page.getByTestId('simple-source-label')).toHaveText('Recorded example')
  await run(page, 'partial')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'unsure')
  await expect(verdict(page)).toContainText('Some checks did not finish.')
})

test('a failed check gives no verdict and no code', async ({ page }) => {
  await open(page)
  await run(page, 'error_quota')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'failed')
  await expect(verdict(page)).toContainText('We could not check this message')
  expect(await simple(page).innerText()).not.toMatch(jargon)
  expect(await simple(page).innerText()).not.toContain('LLM_')
})

// Rendered sizes, button heights and text contrast of the plain layer.
function measure(page: Page) {
  return page.locator('.scanner').evaluate(root => {
    const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number)
    const background = (element: Element | null): number[] => {
      if (!element) return [242, 246, 247]
      const [r, g, b, a = 1] = rgb(getComputedStyle(element).backgroundColor)
      return a > 0 ? [r, g, b] : background(element.parentElement)
    }
    const luminance = (c: number[]) => c.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
    const ratio = (a: number[], b: number[]) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return Math.round((hi + .05) / (lo + .05) * 100) / 100 }
    const colours: Record<string, number> = {}
    let smallest = 99
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('.simple *, .simple-toggle'))) {
      if (!element.checkVisibility() || element.closest('.scanner-announcer') || !Array.from(element.childNodes).some(node => node.nodeType === 3 && node.textContent!.trim())) continue
      const style = getComputedStyle(element)
      smallest = Math.min(smallest, parseFloat(style.fontSize))
      colours[`${style.color} on rgb(${background(element).join(', ')})`] = ratio(rgb(style.color), background(element))
    }
    const heights = Array.from(root.querySelectorAll<HTMLElement>('button, textarea')).map(element => element.getBoundingClientRect().height)
    const title = root.querySelector('.simple-verdict h2')
    return { smallest, lowestButton: Math.min(...heights), title: title ? parseFloat(getComputedStyle(title).fontSize) : null, colours }
  })
}

test('readable sizes and 7:1 contrast; no overflow at narrow width or 200% text', async ({ page }) => {
  await open(page)
  for (const [scenario, tone] of [['completed', 'danger'], ['partial', 'danger'], ['error_quota', 'failed']] as const) {
    await run(page, scenario)
    await expect(verdict(page)).toHaveAttribute('data-tone', tone)
    const measured = await measure(page)
    console.log(scenario, JSON.stringify(measured))
    expect(measured.smallest).toBeGreaterThanOrEqual(20)
    expect(measured.title).toBeGreaterThanOrEqual(32)
    expect(measured.lowestButton).toBeGreaterThanOrEqual(56)
    expect(Math.min(...Object.values(measured.colours))).toBeGreaterThanOrEqual(7)
  }
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'danger')
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const size of ['100%', '200%']) {
      await page.evaluate(value => { document.documentElement.style.fontSize = value }, size)
      expect(await simple(page).evaluate(root => Array.from(root.querySelectorAll<HTMLElement>('*')).filter(element => element.getBoundingClientRect().right > root.getBoundingClientRect().right + 1).map(element => element.className))).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px ${size}`).toBe(true)
      await page.screenshot({ path: `${shots}/result-${width}-${size.replace('%', '')}.png`, fullPage: true })
    }
  }
})

test('reduced motion stops the spinners', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await run(page, 'hold_running')
  await expect(page.locator('.simple-spinner')).toHaveCSS('animation-name', 'none')
  await page.getByRole('button', { name: 'Stop checking' }).click()
})
