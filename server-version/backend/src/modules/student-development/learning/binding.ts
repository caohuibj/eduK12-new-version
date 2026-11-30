import { type LearningTask, LearningProtocolError, loadPrivateLearningMaterials, PRIVATE_STUDENT_BANK_SHA256 } from './materials'
import { freezeArithmeticPlan, freezeJudgmentPlan, freezeRestudyPlan, m04FeedbackPolicyHash } from './protocol'
import { learningReportVersion, type LearningConfig } from './identity'

let loaded: { path: string; bank: ReturnType<typeof loadPrivateLearningMaterials> } | undefined

export function boundLearningMaterials() {
  const path = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
  if (!path) throw new LearningProtocolError('MATERIAL_UNAVAILABLE')
  if (loaded?.path === path) return loaded.bank
  const bank = loadPrivateLearningMaterials(path)
  loaded = { path, bank }
  return bank
}

export function learningConfig(task: LearningTask, band: LearningConfig['band'], form: LearningConfig['form']): LearningConfig {
  return {
    band, form, materialDigest: PRIVATE_STUDENT_BANK_SHA256,
    ...(task === 'M04' ? { feedbackPolicyHash: m04FeedbackPolicyHash } : {}),
    report: { reportVersion: learningReportVersion, referenceMode: 'none' },
  }
}

export function boundLearningPlan(task: LearningTask, config: LearningConfig, seed: string, materials = boundLearningMaterials()) {
  if (config.materialDigest !== PRIVATE_STUDENT_BANK_SHA256 ||
    config.feedbackPolicyHash !== (task === 'M04' ? m04FeedbackPolicyHash : undefined)) {
    throw new LearningProtocolError('REFERENCE_MISMATCH')
  }
  const scope = { band: config.band, form: config.form, seed }
  if (task === 'M03') return freezeJudgmentPlan(materials, { ...scope, task })
  if (task === 'M04') return freezeRestudyPlan(materials, { ...scope, task })
  return freezeArithmeticPlan(materials, { ...scope, task })
}
