import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = mkdtempSync(join(tmpdir(), 'vq-local-demo-'))
const normalDb = join(cwd, 'data', 'queue.sqlite')
const launcher = fileURLToPath(new URL('../scripts/demo.js', import.meta.url))
const env = { ...process.env, QUEUE_DB: normalDb, QUEUE_PILOT_CONFIG: 'invalid', QUEUE_MAIL_KEY: 'unused' }
const options = { cwd, env }
const children = new Set()
mkdirSync(join(cwd, 'data'))
writeFileSync(normalDb, 'Existing installation')

function runReset() {
  return execFileSync(process.execPath, [launcher, '--reset'], { ...options, encoding: 'utf8', timeout: 10000 })
}

async function start() {
  const child = spawn(process.execPath, [launcher], { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
  children.add(child)
  const closed = once(child, 'close')
  let output = ''
  let errors = ''
  child.stderr.on('data', chunk => { errors += chunk })
  const timeout = AbortSignal.timeout(15000)
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => {
      output += chunk
      const origin = output.match(/^http:\/\/127\.0\.0\.1:\d+$/m)?.[0]
      const password = output.match(/Password for all demo accounts in this run: ([\w-]+)\r?\n/)?.[1]
      if (origin && password) resolve({ origin, password, async stop() {
        child.kill()
        await closed
        children.delete(child)
      } })
    })
    closed.then(() => reject(Error('Demo exited before startup. ' + errors)), reject)
    timeout.addEventListener('abort', () => reject(Error('Demo startup timed out. ' + errors)), { once: true })
  })
  return ready
}

let browser
try {
  const demo = await start()
  assert.throws(runReset, /demo is already running/)
  browser = await chromium.launch()
  const visitor = await browser.newPage()
  const staff = await browser.newPage()
  const display = await browser.newPage()
  const company = await browser.newPage()
  const product = await browser.newPage()
  for (const page of [visitor, staff, display, company, product]) page.setDefaultTimeout(10000)

  async function signIn(page, path, username, productLogin = false) {
    await page.goto(demo.origin + path)
    await page.fill(productLogin ? '#productUsername' : '#username', username)
    await page.fill(productLogin ? '#productPassword' : '#key', demo.password)
    await page.click(productLogin ? '#productSubmit' : '#login button[type=submit]')
  }

  await visitor.goto(demo.origin + '/?q=north-general')
  await display.goto(demo.origin + '/display?q=north-general')
  await signIn(staff, '/staff?q=north-general', 'demo.staff')
  await visitor.click('#join')
  await visitor.locator('#number').getByText('A007', { exact: true }).waitFor()
  const receiptUrl = visitor.url()
  await staff.click('#call')
  await display.locator('#displayCalls').getByText('A007', { exact: true }).waitFor()
  await visitor.locator('#arrivalCode').waitFor()
  await staff.click('#openArrival')
  await staff.fill('#staffArrivalCode', await visitor.locator('#arrivalCode').innerText())
  await staff.click('#verifyArrival')
  await staff.click('#complete')
  await visitor.getByRole('heading', { name: 'Visit complete' }).waitFor()

  await signIn(company, '/staff', 'demo.manager')
  await company.click('#sectionNav [data-section=reports]')
  await company.locator('#downloadReport:enabled').waitFor()
  const [download] = await Promise.all([company.waitForEvent('download'), company.click('#downloadReport')])
  assert.match(readFileSync(await download.path(), 'utf8'), /"General service","north-general","Central Branch","7","7"/)

  await company.click('#reportPeriod')
  await company.click('#pickerChoices [data-choice="1"]')
  await company.locator('#downloadReport:enabled').waitFor()
  const [today] = await Promise.all([company.waitForEvent('download'), company.click('#downloadReport')])
  assert.match(readFileSync(await today.path(), 'utf8'), /"General service","north-general","Central Branch","1","1"/)

  await signIn(product, '/admin', 'demo.owner', true)
  await product.click('#sectionNav [data-section=companies]')
  for (const name of ['North Clinic', 'South Clinic']) {
    await product.locator('#companyChoices').getByText(name, { exact: true }).waitFor()
  }
  await demo.stop()
  const restarted = await start()
  const receipt = new URL(receiptUrl)
  await visitor.goto(restarted.origin + receipt.pathname + receipt.search + receipt.hash)
  await visitor.getByRole('heading', { name: 'Visit complete' }).waitFor()
  await restarted.stop()

  assert.match(runReset(), /Local demo reset/)
  const reset = await start()
  await visitor.goto(reset.origin + '/?q=north-general')
  await visitor.click('#join')
  await visitor.locator('#number').getByText('A007', { exact: true }).waitFor()
  assert.equal(readFileSync(normalDb, 'utf8'), 'Existing installation')
  await reset.stop()
  console.log('Passed: local demo launcher, three roles, visitor lifecycle, CSV, restart, reset and database isolation')
} finally {
  await browser?.close()
  await Promise.all([...children].map(async child => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'close')
    child.kill()
    await done
  }))
  rmSync(cwd, { recursive: true, force: true })
}
