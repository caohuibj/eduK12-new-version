import { canonicalHash } from '../assessment-runtime/canonical'
import type { MathSupportSlot } from './compile'
import { mathCoreMaterialSha256 } from './core-identity'
import { buildMathSupportFormSlot } from './form-materials'
import { getMathSupportScaleDraft } from './scale-materials'
import { mathLearningMaterialSha256 } from './learning-identity'
import { describeMathSituationMaterial } from './situation-materials'

export const learningBankSha256 = mathLearningMaterialSha256

/** Freezes immutable material requirements. The assignment transaction resolves current School admission separately. */
export function bindPlannedMathSupportMaterial(slot: MathSupportSlot, position: number) {
  const { tool, slotKey, materialBand } = slot
  let materialHash: string | null = null
  let definitionHash: string | null = null
  let sourceCommitment: string | null = null
  const manifestItemHash = canonicalHash(tool)

  if (tool.origin === 'REUSE') {
    sourceCommitment = tool.sourceBlobSha ?? null
  } else if (tool.kind === 'FORM_SECTION') {
    const { identity } = buildMathSupportFormSlot({ toolId: tool.id, band: materialBand, slotKey, position })
    materialHash = identity.materialHash
    definitionHash = identity.definitionHash
  } else if (tool.kind === 'SCALE') {
    const { identity } = getMathSupportScaleDraft(tool.id, materialBand)
    materialHash = identity.materialHash
    definitionHash = identity.definitionHash
  } else if (tool.kind === 'SITUATIONAL') {
    materialHash = describeMathSituationMaterial(tool.id, materialBand).materialHash
  } else {
    materialHash = tool.kind === 'COGNITIVE' ? mathCoreMaterialSha256 : learningBankSha256
  }

  return {
    position, slotKey, family: tool.kind,
    toolKey: tool.toolKey ?? tool.testType ?? tool.id, sourceId: tool.sourceId ?? null, sourceIds: tool.sourceIds ?? [],
    contentVersion: tool.contentVersion ?? null, engineVersion: tool.engineVersion ?? null,
    scoringVersion: tool.scoringVersion ?? null, parameterVersion: tool.parameterVersion ?? null,
    reportVersion: tool.reportVersion ?? null, configVersion: tool.configVersion ?? null, profile: tool.profile ?? null,
    materialBand, form: tool.form ?? null, locale: 'zh-CN',
    materialHash, definitionHash, sourceCommitment, manifestItemHash,
    admission: slot.state === 'NOT_ADMINISTERED' ? 'NOT_ADMINISTERED' : 'UNRESOLVED',
  } as const
}

export type MathSupportMaterialBinding = ReturnType<typeof bindPlannedMathSupportMaterial>
