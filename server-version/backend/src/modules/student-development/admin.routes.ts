import { emotionConfig, emotionConfigVersion, emotionTestType, emotionVersion, emotionReportVersion } from './emotion/identity'
import { specialtyIdentities, specialtyConfigVersion, specialtyReportVersion, specialtyVersion, type SpecialtyTask } from './specialty/identity'
import { plannedSpecialtyConfig } from './specialty/slot'
import { reasoningConfig } from './reasoning/binding'
import { reasoningConfigVersion, reasoningIdentities, reasoningReportVersion, reasoningVersion, type ReasoningPhase } from './reasoning/identity'
import { frozenReasoningVisits } from './reasoning/schedule'
import { learningConfig } from './learning/binding'
import { learningConfigVersion, learningIdentities, learningReportVersion, learningVersion } from './learning/identity'
import { canonicalHash } from '../assessment-runtime/canonical'
import { prisma } from '../../config/database'
import { listDevelopmentStandardIntake } from './governance/standard-intake'
import { developmentReleaseReview } from './governance/release-review'
import { studentDevelopmentFormDraft } from './form-materials'
import { studentDevelopmentScaleDraft } from './scale-materials'
import { Router } from 'express'
import { error, instrumentError, success } from '../../utils/response'
import { listStudentDevelopmentPlans, selectStudentDevelopmentPlan, StudentDevelopmentError,
  studentDevelopmentManifestHash, studentDevelopmentSelection } from './plans'

/** Mounted behind the existing current System Admin guard. This is authoring metadata. */
const selectionMessages: Record<string, string> = {
  PLAN_UNAVAILABLE: '此方案或版本不可用',
  AGE_UNSUPPORTED: '此方案未开放所选年段',
  SUBJECT_UNSUPPORTED: '此方案未开放所选学科',
  ROLE_UNSUPPORTED: '此方案没有该施测角色的环节',
}
export const studentDevelopmentAdminRouter = Router()
studentDevelopmentAdminRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
studentDevelopmentAdminRouter.get('/', (_req, res) => success(res, {
  manifestHash: studentDevelopmentManifestHash,
  plans: listStudentDevelopmentPlans(),
}))
studentDevelopmentAdminRouter.get('/standard-tools', async (_req, res, next) => {
  try {
    return success(res, { tools: await listDevelopmentStandardIntake(prisma) })
  } catch (cause) {
    next(cause)
  }
})
studentDevelopmentAdminRouter.get('/preview', (req, res, next) => {
  const selection = studentDevelopmentSelection.safeParse(req.query)
  if (!selection.success) return error(res, '请选择完整的方案版本、年段、学科和施测角色', -1, 400)
  try {
    const { plan, slots } = selectStudentDevelopmentPlan(selection.data)
    const visits = frozenReasoningVisits(plan.planKey, slots)
    const preparedSlots = slots.map(
      slot => {
        const { slotKey, logicalTool, family, phase, requiredForReport } = slot
        const base = { slotKey, logicalTool, family, phase, requiredForReport }
        if (family === 'SCALE') {
          const { identity, releaseState, content } = studentDevelopmentScaleDraft(logicalTool, selection.data)
          return { ...base, material: { identity, releaseState, itemCount: content.items.length } }
        }
        if (family === 'FORM_SECTION') {
          const { identity, releaseState, fields } = studentDevelopmentFormDraft(logicalTool, selection.data)
          return { ...base, material: { identity, releaseState, itemCount: fields.length } }
        }
        if (family === 'COGNITIVE' && logicalTool === 'H01') {
          return { ...base, material: { identity: { testType: emotionTestType, engineVersion: emotionVersion,
            scoringVersion: emotionVersion, reportVersion: emotionReportVersion }, releaseState: 'DRAFT_PILOT',
            configurations: (['A', 'B'] as const).map(form => {
              const config = emotionConfig(selection.data.band, form)
              return { form, configVersion: emotionConfigVersion(config), digest: canonicalHash(config) }
            }),
          } }
        }
        if (family === 'COGNITIVE' && Object.prototype.hasOwnProperty.call(specialtyIdentities, logicalTool)) {
          const { testType } = specialtyIdentities[logicalTool as SpecialtyTask]
          const versions = { engineVersion: specialtyVersion, scoringVersion: specialtyVersion, reportVersion: specialtyReportVersion }
          return { ...base, material: {
            identity: { testType, ...versions }, releaseState: 'DRAFT_PILOT',
            configurations: (['A', 'B'] as const).flatMap(form => {
              const config = plannedSpecialtyConfig(slot, selection.data.band, form)
              return config ? [{ form, configVersion: specialtyConfigVersion(config), digest: canonicalHash(config) }] : []
            }),
          } }
        }
        if (family === 'COGNITIVE' && Object.prototype.hasOwnProperty.call(reasoningIdentities, logicalTool)) {
          const { testType } = reasoningIdentities[logicalTool as keyof typeof reasoningIdentities]
          const frozenPhase: ReasoningPhase = phase === 'screen' ? 'G_A' : 'G_B'
          const versions = { engineVersion: reasoningVersion, scoringVersion: reasoningVersion, reportVersion: reasoningReportVersion }
          return { ...base, material: {
            identity: { testType, ...versions }, releaseState: 'DRAFT_PILOT',
            configurations: (['A', 'B'] as const).map(form => {
              const config = reasoningConfig(selection.data.band, form, frozenPhase)
              return { form, configVersion: reasoningConfigVersion(config), digest: canonicalHash(config) }
            }),
          } }
        }
        if (family === 'COGNITIVE' && Object.prototype.hasOwnProperty.call(learningIdentities, logicalTool)) {
          const task = logicalTool as keyof typeof learningIdentities
          const { testType } = learningIdentities[task]
          const versions = { engineVersion: learningVersion, scoringVersion: learningVersion, reportVersion: learningReportVersion }
          return { ...base, material: {
            identity: { testType, ...versions }, releaseState: 'DRAFT_PILOT',
            configurations: (['A', 'B'] as const).map(form => {
              const config = learningConfig(task, selection.data.band, form)
              return { form, configVersion: learningConfigVersion(config.band, form), digest: canonicalHash(config) }
            }),
          } }
        }
        return base
      },
    )
    return success(res, {
      ...(visits ? { visits } : {}),
      selection: selection.data, maturity: plan.maturity, purpose: plan.purpose,
      blockers: plan.blocked ?? ['PILOT_ONLY'],
      slots: preparedSlots,
      releaseReview: developmentReleaseReview({ plan, selection: selection.data, slots: preparedSlots }),
    })
  } catch (cause) {
    if (cause instanceof StudentDevelopmentError) return instrumentError(res, cause.code, selectionMessages[cause.code] ?? '该方案组合不可用', 422)
    next(cause)
  }
})
