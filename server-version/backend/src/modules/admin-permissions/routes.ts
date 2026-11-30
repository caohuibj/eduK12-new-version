import { GIT_RELEASE_USERNAME } from '../../utils/gitReleaseIdentity'
import {prepareAdminStaticSjtMapping,publishAdminStaticSjtMeasurement} from '../situational/static-measurement-admin.service'
import {listAdminEducationPackageSources} from '../education-tools/package-reference.catalog'
import {ContentReleaseError} from '../measurement-content/release'
import {educationAssessmentResourceRouter} from '../education-tools/assessment-resource.routes'
import {ContentAuthorityError} from '../measurement-content/content-authority'
import {issueAdminContentRoot,revokeAdminContentGrant,readAdminContentGrant} from '../measurement-content/admin-authority.service'
import { Router, type Request, type Response, type NextFunction } from 'express'
import { Prisma, type User } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import { authenticate } from '../../middleware/auth'
import { createRedisRateLimiter } from '../../middleware/redisRateLimit'
import { loginRateLimit, withLoginAccountFailureThrottle, withLoginPasswordVerification, recordLoginFailure } from '../../middleware/loginRateLimit'
import { comparePassword, hashPassword, isValidPassword } from '../../utils/password'
import { getSessionToken } from '../../utils/authCookies'
import { verifyToken } from '../../utils/jwt'
import { success, error } from '../../utils/response'
import { SURVEY_WAVE_HANDOFF_ACTION } from './offboarding'
import { ADMIN_ENTRIES, AdminPermissionError, changeEntryGrant, previewEntryOffboarding } from './service'
import { beginAdminRegistration, finishAdminRegistration, beginAdminLogin, finishAdminAuthentication, adminAuthOrigin, adminRequiresTotp, adminSecretHash } from './security'
import { beginAdminTotpRegistration, finishAdminTotp, adminTotpAttemptLimiter } from './totp'
import { requireRecentAdminKey, requireSystemAdmin } from './guards'
import { ADMIN_ENTRY_ACTIVATION, createEntryAdmin, issueEntryAdminEnrollment } from './provisioning'
import { inactiveAccountMessage } from '../../utils/accountStatus'
import { cognitiveIntakeAdminRouter } from '../cognitive/onboarding/admin.routes'
import { studentDevelopmentAdminRouter } from '../student-development/admin.routes'
import { cognitiveAbilityAdminRouter } from '../cognitive-ability/runtime/admin.routes'
import {standardDelegationsRouter} from './standard-delegations.routes'
import {standardDelegationReviewRouter} from './standard-delegation-review.routes'
import { toolLicensesRouter } from '../tool-licensing/routes'
import { tagCatalogRouter } from '../tool-licensing/tags'

const handle = (work: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try { return success(res, await work(req, res)) }
  catch (e) {
    if (e instanceof z.ZodError) return error(res, '输入格式不合法', -1, 400)
    if (e instanceof AdminPermissionError) return error(res, e.message, -1, e.statusCode)
    if (e instanceof ContentAuthorityError) return error(res, e.code, -1, 403)
    if (e instanceof ContentReleaseError) return error(res, e.code, -1, 409)
    next(e)
  }
}
const originGuard = (req: Request, res: Response, next: NextFunction) => {
  try {
    const origin = adminAuthOrigin()
    if (req.get('Origin') !== origin && (req.get('Origin') || !['GET','HEAD','OPTIONS'].includes(req.method)))
      return error(res, '管理操作需要受信任的来源', -1, 403)
    if (req.get('Sec-Fetch-Site') === 'cross-site') return error(res, '管理操作不能跨站发起', -1, 403)
    next()
  } catch (e) { next(e) }
}
const limiter = createRedisRateLimiter({ name: 'admin-security', limit: 30, windowSeconds: 300, key: req => req.user?.userId ?? req.ip ?? 'unknown' })
const encoded = z.string().min(1).max(65536)
const credential = z.object({ id: z.string().min(1).max(2048), rawId: z.string().min(1).max(2048),
  type: z.literal('public-key'), clientExtensionResults: z.record(z.string(), z.unknown()),
  authenticatorAttachment: z.enum(['platform','cross-platform']).optional() }).strict()
const registration = z.object({ response: credential.extend({ response: z.object({
  clientDataJSON: encoded, attestationObject: encoded,
  transports: z.array(z.enum(['usb','nfc','ble','internal','hybrid','cable','smart-card'])).optional(),
}).strict() }) }).strict()
const assertion = z.object({ response: credential.extend({ response: z.object({
  clientDataJSON: encoded, authenticatorData: encoded, signature: encoded, userHandle: encoded.optional(),
}).strict() }) }).strict()
export const adminSecurityRouter = Router()
adminSecurityRouter.use(originGuard, limiter)
adminSecurityRouter.post('/registration/options', loginRateLimit, withLoginAccountFailureThrottle(handle(async (req, res) => {
  const input = z.object({ username: z.string().min(1).max(320), password: z.string().min(1).max(128), enrollmentToken: z.string().length(43) }).strict().parse(req.body)
  const user = input.username === GIT_RELEASE_USERNAME ? null : await prisma.user.findUnique({ where: { username: input.username } })
  const ok = await withLoginPasswordVerification(() => comparePassword(input.password, user?.passwordHash ?? '$2a$10$fuhNGsB2Z5/iwZtxlw1usOIb5sbX2OzkV/cccQJRbkSpHu2ZPql.a'))
  if (!ok || !user) { await recordLoginFailure(req); throw new AdminPermissionError(403, '登记凭据无效') }
  return beginAdminRegistration(req, res, user.id, input.enrollmentToken)
})))
adminSecurityRouter.post('/registration/verify', handle(req => finishAdminRegistration(req, registration.parse(req.body).response)))
adminSecurityRouter.post('/authentication/verify', handle((req, res) => finishAdminAuthentication(req, res, assertion.parse(req.body).response)))
adminSecurityRouter.post('/totp/registration/options', loginRateLimit, withLoginAccountFailureThrottle(handle(async (req, res) => {
  const input = z.object({ username: z.string().min(1).max(320), password: z.string().min(1).max(128),
    enrollmentToken: z.string().length(43), activate: z.boolean().optional() }).strict().parse(req.body)
  const user = input.username === GIT_RELEASE_USERNAME ? null : await prisma.user.findUnique({ where: { username: input.username } })
  let initialPasswordHash: string | undefined
  if (input.activate) {
    const ticket = await prisma.adminSecurityChallenge.findUnique({ where: { idHash: adminSecretHash(input.enrollmentToken) } })
    if (!user || !ticket || ticket.userId !== user.id || ticket.tokenVersion !== user.tokenVersion
      || ticket.purpose !== 'ENROLLMENT' || ticket.challenge !== ADMIN_ENTRY_ACTIVATION || ticket.expiresAt <= new Date()) {
      await recordLoginFailure(req)
      throw new AdminPermissionError(403, '登记凭据无效')
    }
    if (!isValidPassword(input.password)) throw new AdminPermissionError(400, '密码至少 8 个字符，包含字母和数字')
    initialPasswordHash = await withLoginPasswordVerification(() => hashPassword(input.password))
  } else {
    const ok = await withLoginPasswordVerification(() => comparePassword(input.password, user?.passwordHash ?? '$2a$10$fuhNGsB2Z5/iwZtxlw1usOIb5sbX2OzkV/cccQJRbkSpHu2ZPql.a'))
    if (!ok || !user) { await recordLoginFailure(req); throw new AdminPermissionError(403, '登记凭据无效') }
  }
  return beginAdminTotpRegistration(req, res, user!.id, input.enrollmentToken, initialPasswordHash)
})))
const totpCode = z.object({ code: z.string().regex(/^\d{6}$/) }).strict()
// Even malformed OTPs reach the service and consume their one-use challenge.
const readTotpCode = (req: Request) => totpCode.safeParse(req.body).success ? (req.body as { code: string }).code : ''
adminSecurityRouter.post('/totp/registration/verify', adminTotpAttemptLimiter, handle((req, res) => finishAdminTotp(req, res, readTotpCode(req), 'REGISTER')))
adminSecurityRouter.post('/totp/authentication/verify', adminTotpAttemptLimiter, handle((req, res) => finishAdminTotp(req, res, readTotpCode(req), 'LOGIN')))
adminSecurityRouter.post('/step-up/options', authenticate, handle((req, res) => {
  const input = z.object({ method: z.enum(['TOTP', 'SECURITY_KEY']).optional() }).strict().parse(req.body)
  const claims = verifyToken(getSessionToken(req)!)!
  if (!claims.adminSessionId) throw new AdminPermissionError(403, '当前会话不可重新认证')
  return beginAdminLogin(req, res, req.user!.userId, claims.adminSessionId, undefined, input.method)
}))
adminSecurityRouter.post('/step-up/verify', authenticate, handle((req, res) => {
  const claims = verifyToken(getSessionToken(req)!)!
  if (!claims.adminSessionId) throw new AdminPermissionError(403, '当前会话不可重新认证')
  return finishAdminAuthentication(req, res, assertion.parse(req.body).response, claims.adminSessionId)
}))
adminSecurityRouter.post('/totp/step-up/verify', authenticate, adminTotpAttemptLimiter, handle((req, res) => {
  const claims = verifyToken(getSessionToken(req)!)!
  if (!claims.adminSessionId) throw new AdminPermissionError(403, '当前会话不可重新认证')
  return finishAdminTotp(req, res, readTotpCode(req), 'STEP_UP', claims.adminSessionId)
}))

export const adminToolCatalogRouter = Router()
adminToolCatalogRouter.use(authenticate, originGuard, limiter, tagCatalogRouter)

export const adminPermissionsRouter = Router()
adminPermissionsRouter.use(authenticate, originGuard, requireSystemAdmin, limiter)
adminPermissionsRouter.use('/cognitive-intake', cognitiveIntakeAdminRouter)
adminPermissionsRouter.use('/student-development', studentDevelopmentAdminRouter)
adminPermissionsRouter.use('/cognitive-ability', cognitiveAbilityAdminRouter)
adminPermissionsRouter.use('/standard-delegations', standardDelegationsRouter)
adminPermissionsRouter.use('/standard-delegation-review', standardDelegationReviewRouter)
adminPermissionsRouter.use('/tool-licenses', toolLicensesRouter)
// System administrators act in their existing management entry. This never
// permits a Training cookie to authenticate School or Teacher product routes.
adminPermissionsRouter.use('/education/school/organizations/:organizationId/assessment-resource-registrations',requireRecentAdminKey,educationAssessmentResourceRouter('SCHOOL',requireRecentAdminKey))
adminPermissionsRouter.use('/education/teacher/organizations/:organizationId/assessment-resource-registrations',requireRecentAdminKey,educationAssessmentResourceRouter('TEACHER',requireRecentAdminKey))
adminPermissionsRouter.get('/accounts', handle(async req => {
  const query = z.object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    keyword: z.string().trim().max(100).default(''),
    scope: z.enum(['administrators', 'directory']).default('directory'),
    entry: z.enum(['SYSTEM', ...ADMIN_ENTRIES]).optional(),
  }).strict().parse(req.query)
  const pageSize = 25
  const activeGrant = Prisma.sql`EXISTS (
    SELECT 1 FROM admin_entry_grants g
    WHERE g.user_id = u.id AND g.revoked_at IS NULL
      AND g.entry IN (${Prisma.join(query.entry && query.entry !== 'SYSTEM' ? [query.entry] : ADMIN_ENTRIES)})
  )`
  const authorityFilter = query.entry === 'SYSTEM' ? Prisma.sql`AND u.platform_role = 'SYSTEM_ADMIN'`
    : query.entry ? Prisma.sql`AND u.platform_role = 'STANDARD' AND ${activeGrant}`
    : query.scope === 'administrators' ? Prisma.sql`AND (u.platform_role = 'SYSTEM_ADMIN' OR ${activeGrant})`
    : Prisma.empty
  type AccountRow = Pick<User, 'id' | 'username' | 'role' | 'platformRole' | 'isActive' | 'isFrozen' | 'expiresAt' | 'mustChangePassword' | 'teacherApproved'>
  const rows = await prisma.$queryRaw<AccountRow[]>`
    SELECT u.id, u.username, u.role, u.platform_role AS "platformRole",
      u.is_active AS "isActive", u.is_frozen AS "isFrozen", u.expires_at AS "expiresAt",
      u.must_change_password AS "mustChangePassword", u.teacher_approved AS "teacherApproved"
    FROM users u
    WHERE u.account_domain IN ('LEGACY', 'TRAINING') ${authorityFilter}
      ${query.keyword ? Prisma.sql`AND strpos(lower(u.username), lower(${query.keyword})) > 0` : Prisma.empty}
    ORDER BY u.username, u.id
    LIMIT ${pageSize + 1} OFFSET ${(query.page - 1) * pageSize}
  `
  const users = rows.slice(0, pageSize)
  const ids = users.map(u => u.id)
  const [grants, totp, securityKeys] = await Promise.all([
    prisma.adminEntryGrant.findMany({ where: { userId: { in: ids } } }),
    prisma.adminTotpCredential.findMany({ where: { userId: { in: ids } }, select: { userId: true } }),
    prisma.adminSecurityKey.findMany({ where: { userId: { in: ids } }, distinct: ['userId'], select: { userId: true } }),
  ])
  const totpUsers = new Set(totp.map(row => row.userId)), keyUsers = new Set(securityKeys.map(row => row.userId))
  const byUser = new Map<string, typeof grants>()
  for (const grant of grants) byUser.set(grant.userId, [...(byUser.get(grant.userId) ?? []), grant])
  const accounts = users.map(user => {
    const accountStatus = user.isFrozen ? 'FROZEN' : user.expiresAt && user.expiresAt <= new Date() ? 'EXPIRED'
      : inactiveAccountMessage(user) ? 'INACTIVE' : user.mustChangePassword ? 'PASSWORD_CHANGE_REQUIRED' : 'ACTIVE'
    const mfaStatus = totpUsers.has(user.id) ? 'TOTP' : keyUsers.has(user.id) ? 'SECURITY_KEY_ONLY' : 'UNBOUND'
    const operable = accountStatus === 'ACTIVE' && (mfaStatus === 'TOTP'
      || (mfaStatus === 'SECURITY_KEY_ONLY' && !adminRequiresTotp()))
    return { id: user.id, username: user.username, role: user.role, platformRole: user.platformRole,
      isActive: user.isActive, accountStatus, mfaStatus, operable, entries: ADMIN_ENTRIES.map(entry => {
        const grant = byUser.get(user.id)?.find(row => row.entry === entry)
        return { entry, active: Boolean(grant && !grant.revokedAt), version: grant?.version ?? 0 }
      }),
    }
  })
  return { page: query.page, pageSize, hasMore: rows.length > pageSize, accounts,
    operableOnPage: accounts.filter(account => account.operable
      && (account.platformRole === 'SYSTEM_ADMIN' || account.entries.some(entry => entry.active))).length,
  }
}))
adminPermissionsRouter.get('/education/schools', handle(async req => {
  const { keyword } = z.object({ keyword: z.string().trim().min(1).max(120) }).strict().parse(req.query)
  const matches = await prisma.$queryRaw<Array<{ id: string; name: string }>>`
    SELECT id, name FROM organizations
    WHERE product_domain = 'SCHOOL' AND status = 'ACTIVE'
      AND (id = ${keyword} OR strpos(lower(name), lower(${keyword})) > 0)
    ORDER BY name, id LIMIT 10
  `
  return matches
}))
const enrollmentReason = z.string().trim().min(1).max(500)
adminPermissionsRouter.post('/accounts', requireRecentAdminKey, handle(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const input = z.object({ username: z.string().trim().regex(/^[A-Za-z0-9_.-]{4,64}$/),
    entry: z.enum(ADMIN_ENTRIES), reason: enrollmentReason }).strict().parse(req.body)
  return createEntryAdmin({ ...input, actorUserId: req.user!.userId, actorSession: req.user! })
}))
adminPermissionsRouter.post('/accounts/:id/enrollment', requireRecentAdminKey, handle(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const { reason } = z.object({ reason: enrollmentReason }).strict().parse(req.body)
  return issueEntryAdminEnrollment({ targetUserId: z.string().guid().parse(req.params.id),
    actorUserId: req.user!.userId, actorSession: req.user!, reason })
}))
adminPermissionsRouter.get('/accounts/:id/entries/:entry/offboarding',handle(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const {successorId}=z.object({successorId:z.string().guid().optional()}).strict().parse(req.query)
  return previewEntryOffboarding(z.string().guid().parse(req.params.id),z.enum(ADMIN_ENTRIES).parse(req.params.entry),successorId)
}))
const impactDigest=z.string().regex(/^[a-f0-9]{64}$/)
const offboarding=z.discriminatedUnion('mode',[
  z.strictObject({mode:z.literal('PLANNED'),digest:impactDigest,successorId:z.string().guid().optional()}),
  z.strictObject({mode:z.literal('EMERGENCY'),digest:impactDigest.optional()}),
])
adminPermissionsRouter.put('/accounts/:id/entries/:entry', requireRecentAdminKey, handle(req => {
  const body = z.object({ active: z.boolean(), expectedVersion: z.number().int().min(0), reason: enrollmentReason, offboarding:offboarding.optional() }).strict()
    .refine(input=>input.active?!input.offboarding:Boolean(input.offboarding),'请选择撤权方式').parse(req.body)
  return changeEntryGrant({ actorUserId: req.user!.userId, targetUserId: z.string().guid().parse(req.params.id),
    entry: z.enum(ADMIN_ENTRIES).parse(req.params.entry), actorSession: req.user!, ...body })
}))
adminPermissionsRouter.get('/audit', handle(req => {
  const input = z.object({ targetUserId: z.string().guid(), page: z.coerce.number().int().min(1).max(10000).default(1) }).strict().parse(req.query)
  return prisma.adminAuthorizationAudit.findMany({ where: { targetUserId: input.targetUserId, action:{not:SURVEY_WAVE_HANDOFF_ACTION} }, take: 25, skip: (input.page - 1) * 25,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
}))

// Fixed first-wave content domains only. Uses the existing management session,
// origin and rate boundaries; the transaction rechecks strong authentication.
adminPermissionsRouter.post('/content-grants',requireRecentAdminKey,handle(req=>
  issueAdminContentRoot(req.user!.userId,req.user!,req.body)))
adminPermissionsRouter.get('/education-package-sources',requireRecentAdminKey,handle(req=>
  listAdminEducationPackageSources(req.user!.userId,req.user!,req.query)))
adminPermissionsRouter.post('/content-grants/:id/revoke',requireRecentAdminKey,handle(req=>
  revokeAdminContentGrant(req.user!.userId,req.user!,z.string().guid().parse(req.params.id),req.body)))

adminPermissionsRouter.get('/content-grants/:id',requireRecentAdminKey,handle(req=>
  readAdminContentGrant(req.user!.userId,req.user!,z.string().guid().parse(req.params.id))))

adminPermissionsRouter.post('/static-sjt/prepare',requireRecentAdminKey,handle(req=>
  prepareAdminStaticSjtMapping(req.user!.userId,req.user!,req.body)))
adminPermissionsRouter.post('/static-sjt/publish',requireRecentAdminKey,handle(req=>
  publishAdminStaticSjtMeasurement(req.user!.userId,req.user!,req.body)))
