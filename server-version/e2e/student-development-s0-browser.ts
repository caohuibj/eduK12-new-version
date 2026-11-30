import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import express from '../backend/node_modules/express'
import { build } from '../backend/node_modules/esbuild'
import { chromium } from '../backend/node_modules/playwright-core'
import { requireSystemAdmin } from '../backend/src/modules/admin-permissions/guards'
import { studentDevelopmentAdminRouter } from '../backend/src/modules/student-development/admin.routes'

async function main() {
  const frontend = resolve(__dirname, '../frontend')
  const compiled = await build({
    stdin: { contents: `
      import {createRoot} from 'react-dom/client'
      import StudentDevelopmentPlans from './src/pages/admin/StudentDevelopmentPlans'
      createRoot(document.getElementById('root')).render(<StudentDevelopmentPlans />)
    `, resolveDir: frontend, loader: 'tsx', sourcefile: 'app.tsx' },
    bundle: true, write: false, jsx: 'automatic', platform: 'browser', outdir: 'in-memory',
  })
  const route = '/api/admin/permissions/student-development'
  const app = express()
  app.get('/', (_req, res) => res.type('html').send(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>'))
  app.get('/app.js', (_req, res) => res.type('application/javascript').send(compiled.outputFiles.find(file => file.path.endsWith('.js'))!.text))
  app.get('/app.css', (_req, res) => res.type('text/css').send(compiled.outputFiles.find(file => file.path.endsWith('.css'))!.text))
  // The only synthetic seam is the authenticated principal. Use the real guard,
  // plan catalog, selection API and frontend panel behind it.
  app.use(route, (req, _res, next) => {
    if (req.get('X-S0-Synthetic-Admin') === 'yes') Object.assign(req, { user: { platformRole: 'SYSTEM_ADMIN' } })
    next()
  }, requireSystemAdmin, studentDevelopmentAdminRouter)
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise<void>((ready, reject) => { server.once('listening', ready); server.once('error', reject) })
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const base = `http://127.0.0.1:${address.port}`
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox'],
    })
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
      assert.equal((await page.request.get(base + route)).status(), 403)
      const headers = { 'X-S0-Synthetic-Admin': 'yes' }
      await page.setExtraHTTPHeaders(headers)
      await page.goto(base)
      await page.getByText('学生发展三场景', { exact: true }).click()
      page.setDefaultTimeout(10000)
      const catalogResponse = page.waitForResponse(response => response.url() === base + route)
      await page.getByRole('button', { name: '读取方案目录' }).click()
      const response = await catalogResponse
      assert.equal(response.status(), 200, (await response.text()).slice(0, 250))
      assert.equal((await response.json()).data.plans.length, 25)
      await page.getByRole('combobox', { name: '方案', exact: true }).selectOption('G_D_MATH')
      await page.getByLabel('年段').selectOption('G79')
      await page.getByLabel('施测角色').selectOption('school_proctor')
      await page.getByRole('button', { name: '查看本角色的测评环节' }).click()
      const table = page.getByRole('table', { name: '本角色测评环节' })
      await table.getByText('G05', { exact: true }).waitFor()
      assert.equal(await table.getByText('stu_context_v1', { exact: true }).count(), 0)
      await page.getByLabel('施测角色').selectOption('student')
      await page.getByRole('button', { name: '查看本角色的测评环节' }).click()
      await table.getByText('stu_context_v1', { exact: true }).waitFor()
      assert.equal(await table.getByText('G05', { exact: true }).count(), 0)

      await page.getByRole('combobox', { name: '方案', exact: true }).selectOption('H_B')
      await page.getByText('需要 SDQ 电子版授权', { exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: '查看本角色的测评环节' }).count(), 0)
      assert.equal(await table.count(), 0)

      const forbiddenScope = await page.request.get(base + route
        + '/preview?planKey=M_A&version=1.0.0&band=G79&subject=general&role=student', { headers })
      assert.equal(forbiddenScope.status(), 422)
      assert.equal((await forbiddenScope.json()).code, 'SUBJECT_UNSUPPORTED')
      const data = await (await page.request.get(base + route, { headers })).json()
      assert.equal(data.data.plans.length, 25)
      assert.doesNotMatch(JSON.stringify(data), /ruleCoefficients|studyTarget|"key"\s*:/)
      console.log('PASS: admin guard, role-specific preview, scope refusal and original HOLD in Chromium')
    } finally { await browser.close() }
  } finally { server.close() }
}

void main().catch(cause => { console.error(cause); process.exitCode = 1 })
