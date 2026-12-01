import {catalogDiscoveryQueryFields} from '../scale/library/catalog-discovery'
import {getPaginationParams} from '../../utils/pagination'
import { Router, type Request, type Response, type NextFunction } from 'express'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { authenticate, requireTeacher } from '../../middleware/auth'
import { requireSystemAdmin } from '../admin-permissions/guards'
import { prisma } from '../../config/database'
import { success, error } from '../../utils/response'
import { bundleProductService, bundleDefinitionProvider } from './service'
import * as analysis from './analysis'
import * as authoring from './admin-authoring'
import {trainingTrackingSelectionSchema} from '../composite/personal-tracking'
const router = Router()
const handle = (fn: (req: Request) => Promise<unknown>, conditional = false) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = await fn(req)
    if (conditional) {
      // Authorization and audience projection both run before a conditional response.
      const serialized = JSON.stringify({ code: 0, message: '操作成功', data: body })
      const tag = createHash('sha256').update(serialized).digest('hex')
      res.set({ 'Cache-Control': 'private, no-cache', ETag: `"${tag}"` })
      if (req.fresh) return res.status(304).end()
      return res.type('application/json').send(serialized)
    }
    return success(res, body)
  } catch (e: any) {
    if (e instanceof z.ZodError) return error(res, e.issues.map(v => v.message).join('; '), -1, 400)
    if (e.statusCode >= 400 && e.statusCode < 500) return error(res, e.message, -1, e.statusCode)
    return next(e)
  }
}
router.use(authenticate)
router.get('/admin/definitions', requireSystemAdmin, handle(req => authoring.listPackageDrafts(prisma, req.user!)))
router.post('/admin/preview', requireSystemAdmin, handle(async req => authoring.previewPackage(req.user!, req.body)))
router.post('/admin/definitions', requireSystemAdmin, handle(req => authoring.savePackage(prisma, req.user!, req.body)))
router.get('/admin/definitions/:key/:version', requireSystemAdmin, handle(req => authoring.getPackageDraft(prisma, req.user!, req.params.key, req.params.version)))
router.post('/admin/definitions/:key/:version/approve', requireSystemAdmin, handle(req => authoring.approvePackage(prisma, req.user!, req.params.key, req.params.version, req.body)))
router.use(requireTeacher)
const refreshCatalog = async (_req: Request, _res: Response, next: NextFunction) => { try { await authoring.refreshPublishedPackages(prisma, bundleDefinitionProvider); next() } catch (error) { next(error) } }
router.get('/catalog', refreshCatalog, handle(req => req.query.view==='training-catalog'?bundleProductService.catalog(req.user!,{pagination:getPaginationParams(req),filters:z.object({...catalogDiscoveryQueryFields,status:z.string().trim().max(24).optional()}).parse(req.query)}):bundleProductService.catalog(req.user!)))
router.get('/', handle(req => bundleProductService.list(req.user!)))
router.post('/', refreshCatalog, handle(req => bundleProductService.create(req.user!, req.body)))
router.get('/attempts/:attemptId/history', handle(req => analysis.history(req.user!, req.params.attemptId)))
router.get('/attempts/:attemptId/report', handle(async req => {
  await analysis.authorizeStaff(req.user!, req.params.attemptId)
  const query = z.object({ analysisId: z.string().guid().optional() }).strict().parse(req.query)
  return analysis.readReport(req.params.attemptId, req.user!.role === 'ADMIN' ? 'admin' : 'teacher', query.analysisId)
}, true))
router.post('/attempts/:attemptId/reanalyze', refreshCatalog, handle(req => analysis.reanalyze(req.user!, req.params.attemptId, req.body,
  bundleDefinitionProvider, bundleProductService.eligible)))
router.post('/attempts/:attemptId/retry', handle(async req => {
  await analysis.authorizeStaff(req.user!, req.params.attemptId)
  const { analysisId } = z.object({ analysisId: z.string().guid() }).strict().parse(req.body)
  const previous = await analysis.readReport(req.params.attemptId, req.user!.role === 'ADMIN' ? 'admin' : 'teacher', analysisId)
  await analysis.processAnalysis(previous.analysisId)
  return analysis.readReport(req.params.attemptId, req.user!.role === 'ADMIN' ? 'admin' : 'teacher', analysisId)
}))
router.get('/:id', handle(req => bundleProductService.detail(req.user!, req.params.id)))
router.post('/:id/publish', refreshCatalog, handle(req => {
  const input=z.object({revision:z.number().int().nonnegative(),tracking:trainingTrackingSelectionSchema.optional()}).strict().parse(req.body)
  return bundleProductService.publish(req.user!,req.params.id,input.revision,input.tracking)
}))
router.post('/:id/next-wave',refreshCatalog,handle(req=>bundleProductService.nextWave(req.user!,req.params.id,req.body)))
router.post('/:id/archive', handle(req => bundleProductService.archive(req.user!, req.params.id,
  z.object({ revision: z.number().int().nonnegative() }).strict().parse(req.body).revision)))
export default router
