import type { RequestHandler, Router } from 'express'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { instrumentError, success } from '../../../utils/response'
import { AdminPermissionError } from '../../admin-permissions/service'
import { resolveTrainingCognitiveProfileForNewTask } from '../../assessment-authorization/training-cognitive-profile-use'
import { matrixControlledIdentities, matrixControlledVersion } from './matrix-material'
import {
  buildTrainingMatrixDemoView, loadReviewedTrainingMatrixDemo, TrainingMatrixDemoUnavailable,
  trainingMatrixDemoActionSchema, trainingMatrixDemoConfigSchema, type TrainingMatrixDemoAction,
} from './training-matrix-demo'

const configIdSchema = z.string().guid()
const code = 'TRAINING_MATRIX_DEMO_UNAVAILABLE'
const message = '当前账号的矩阵练习演示不可用'

/** One read-only transaction for current grant, entry policy, published source and approved material. */
export async function executeTrainingMatrixDemoAction(tx: Prisma.TransactionClient, input: {
  actorId: string
  configId: string
  action: TrainingMatrixDemoAction
}) {
  const { configId, actorId, action } = input
  const current = await resolveTrainingCognitiveProfileForNewTask(tx, actorId, configId)
  const identity = current?.artifact.identity
  if (!current || !identity || identity.configId !== configId || current.artifact.schemaVersion !== 2
    || identity.testType !== matrixControlledIdentities.R01.testType || identity.profile !== 'experience'
    || identity.engineVersion !== matrixControlledVersion || identity.scoringVersion !== matrixControlledVersion
    || current.selectedBinding.binding.product !== 'TRAINING'
    || current.selectedBinding.binding.authorization.kind !== 'COGNITIVE_PROFILE_USE'
    || current.selectedBinding.binding.authorization.recipientId !== actorId) throw new TrainingMatrixDemoUnavailable()
  const config = trainingMatrixDemoConfigSchema.safeParse(current.artifact.resolvedConfig)
  if (!config.success) throw new TrainingMatrixDemoUnavailable()
  const material = await loadReviewedTrainingMatrixDemo({
    configId, config: config.data, profileArtifactHash: current.pin.artifactHash,
  }, new Date())
  return buildTrainingMatrixDemoView(material, action)
}

export function mountTrainingMatrixDemoRoutes(router: Router, middleware: RequestHandler[]) {
  router.post('/cognitive-ability/enmr-demo/:configId', ...middleware, async (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store')
    const principal = req.user
    if (!principal?.userId || principal.role !== 'TEACHER'
      || !['TRAINING', 'LEGACY'].includes(principal.accountDomain ?? '')) return instrumentError(res, code, message, 404)

    const configId = configIdSchema.safeParse(req.params.configId)
    const action = trainingMatrixDemoActionSchema.safeParse(req.body)
    if (!configId.success || !action.success) return instrumentError(res, code, '矩阵演示请求无效', 400)
    try {
      const payload = await prisma.$transaction(tx => executeTrainingMatrixDemoAction(tx, {
        actorId: principal.userId, configId: configId.data, action: action.data,
      }))
      return success(res, payload)
    } catch (cause) {
      if (cause instanceof TrainingMatrixDemoUnavailable || cause instanceof AdminPermissionError) {
        return instrumentError(res, code, message, 404)
      }
      return next(cause)
    }
  })
}
