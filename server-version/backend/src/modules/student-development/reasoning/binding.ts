import { PRIVATE_STUDENT_BANK_SHA256, StudentDevelopmentProtocolError } from '../private-bank'
import { reasoningConfigVersion, reasoningReportVersion, type ReasoningConfig } from './identity'
import { loadPrivateReasoningMaterials, type ReasoningBank } from './materials'

let bound: { path: string; bank: ReasoningBank } | undefined
function mismatch(): never { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export function boundReasoningMaterials(): ReasoningBank {
  const path = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
  if (!path) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  if (bound?.path !== path) bound = { path, bank: loadPrivateReasoningMaterials(path) }
  return bound.bank
}

export function reasoningConfig(band: ReasoningConfig['band'], form: ReasoningConfig['form'], phase: ReasoningConfig['phase']): ReasoningConfig {
  return { band, form, phase, materialDigest: PRIVATE_STUDENT_BANK_SHA256,
    report: { reportVersion: reasoningReportVersion, referenceMode: 'none' } }
}

export function assertReasoningConfig(config: ReasoningConfig, version?: string): void {
  if (config.materialDigest !== PRIVATE_STUDENT_BANK_SHA256
    || (version !== undefined && version !== reasoningConfigVersion(config))) mismatch()
}
