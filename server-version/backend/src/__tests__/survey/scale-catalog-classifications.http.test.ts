import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const database = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('../../config/database', () => ({ prisma: { $queryRaw: database.query } }))
vi.mock('../../middleware/redisRateLimit', () => ({
  createRedisRateLimiter: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}))
vi.mock('../../utils/sessionRevocation', () => ({ isSessionRevoked: async () => false }))

import { listScaleInstrumentSources } from '../../modules/scale/onboarding/instrument-registry'
import assignments from '../../modules/survey/scale-catalog-assignments.json'
import { surveyStandardTripletRouter } from '../../modules/survey/standard-triplet.routes'
import { UserRole } from '../../types'
import { generateToken } from '../../utils/jwt'

const systemId = 'catalog-fixture-system'
const entryAdminId = 'catalog-fixture-entry-admin'
const workbookId = 'synthetic_Catalog_Workbook_0123456789'
const routePath = '/api/platform/survey-standard/catalog/classifications'

describe('standard scale classifications HTTP boundary', () => {
  let server: Server
  let base: string

  beforeAll(async () => {
    const app = express()
    app.use('/api/platform/survey-standard', surveyStandardTripletRouter)
    app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
      res.status(500).json({ message: error.message }),
    )
    server = await new Promise<Server>(resolve => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
    })
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  })
  afterAll(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  })

  beforeEach(() => {
    vi.stubEnv('SCALE_CATALOG_REVIEW_WORKBOOK_ID', undefined)
    database.query.mockImplementation(async (statement: TemplateStringsArray, actorId: string) => {
      const sql = statement.join('?')
      if (sql.includes('WITH target_user AS MATERIALIZED')) {
        return [{
          userId: actorId,
          username: actorId,
          accountDomain: 'TRAINING',
          role: UserRole.ADMIN,
          platformRole: actorId === systemId ? 'SYSTEM_ADMIN' : 'STANDARD',
          entryGrants: actorId === entryAdminId ? [{ entry: 'TRAINING', version: 1 }] : [],
          tokenVersion: 0,
          mustChangePassword: false,
          isActive: true,
          isFrozen: false,
          expiresAt: null,
          teacherApproved: true,
        }]
      }
      if (sql.includes("platform_role='SYSTEM_ADMIN'") && sql.includes('FOR SHARE')) {
        return actorId === systemId ? [{ id: actorId }] : []
      }
      throw new Error('Unexpected query in catalog classifications fixture')
    })
  })
  afterEach(() => vi.unstubAllEnvs())

  async function read(actorId?: string) {
    const session = actorId ? generateToken({
      userId: actorId,
      username: actorId,
      role: UserRole.ADMIN,
      accountDomain: 'TRAINING',
      tokenVersion: 0,
      adminVerifiedAt: Math.floor(Date.now() / 1000),
      adminSessionId: 'synthetic-system-session',
      adminAuthenticationMethod: 'TOTP',
    }) : undefined
    const response = await fetch(base + routePath, { headers: session ? { Cookie: 'ptool_session=' + session } : {} })
    return { status: response.status, cacheControl: response.headers.get('cache-control'), body: await response.json() }
  }

  it('returns the full set of public fields and no workbook when it is unconfigured', async () => {
    const result = await read(systemId)
    expect(result.status).toBe(200)
    expect(result.cacheControl).toBe('no-store')
    expect(result.body.data).toEqual({ ...assignments, reviewWorkbookUrl: null })
    const classified = result.body.data.assignments.map((row: { key: string; version: string }) => row.key + '@' + row.version)
    const registered = listScaleInstrumentSources().map(({ identity }) => identity.instrumentKey + '@' + identity.instrumentVersion)
    expect(classified.sort()).toEqual(registered.sort())
  })

  it('adds only the validated runtime workbook address', async () => {
    vi.stubEnv('SCALE_CATALOG_REVIEW_WORKBOOK_ID', ' ' + workbookId + ' ')
    const result = await read(systemId)
    expect(result.status).toBe(200)
    expect(result.body.data).toEqual({
      ...assignments,
      reviewWorkbookUrl: 'https://docs.google.com/spreadsheets/d/' + workbookId + '/edit',
    })
  })

  it('omits an invalid runtime value from the response', async () => {
    const invalid = workbookId + '/edit?host=fixture.invalid'
    vi.stubEnv('SCALE_CATALOG_REVIEW_WORKBOOK_ID', invalid)
    const result = await read(systemId)
    expect(result.status).toBe(200)
    expect(result.body.data.reviewWorkbookUrl).toBeNull()
    expect(JSON.stringify(result.body)).not.toContain(invalid)
  })

  it('does not expose the workbook or the response data without system authority', async () => {
    vi.stubEnv('SCALE_CATALOG_REVIEW_WORKBOOK_ID', workbookId)
    const anonymous = await read()
    const entryAdmin = await read(entryAdminId)
    expect(anonymous.status).toBe(401)
    expect(entryAdmin.status).toBe(403)
    for (const result of [anonymous, entryAdmin]) {
      expect(result.body).not.toHaveProperty('data.reviewWorkbookUrl')
      expect(result.body).not.toHaveProperty('data.assignments')
      expect(JSON.stringify(result.body)).not.toContain(workbookId)
    }
  })
})
