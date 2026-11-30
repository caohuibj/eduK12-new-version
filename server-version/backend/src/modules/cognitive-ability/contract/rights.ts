import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import {
  cognitiveAbilityDigest,
  cognitiveAbilityEntryTypes,
  cognitiveAbilityVersionRefSchema,
  type CognitiveAbilityBinding,
  type CognitiveAbilityVersionRef,
} from './freeze'

export const cognitiveAbilityUses = ['EDUCATIONAL_USE', 'CONTROLLED_RESEARCH', 'TRAINING_DEMO'] as const
export type CognitiveAbilityUse = typeof cognitiveAbilityUses[number]

export const cognitiveAbilityRightsFileSchema = z.object({
  fileId: z.string().min(1).max(256),
  sha256: cognitiveAbilityDigest,
}).strict()
const date = z.string().datetime({ offset: true })
export const cognitiveAbilityRightsEvidenceSchema = z.object({
  reviewKey: cognitiveAbilityVersionRefSchema.shape.key,
  reviewVersion: cognitiveAbilityVersionRefSchema.shape.version,
  bankVersion: cognitiveAbilityVersionRefSchema,
  uses: z.array(z.enum(cognitiveAbilityUses)).min(1).max(cognitiveAbilityUses.length),
  entryTypes: z.array(z.enum(cognitiveAbilityEntryTypes)).min(1).max(cognitiveAbilityEntryTypes.length),
  locales: z.array(z.string().min(2).max(35)).min(1).max(32),
  validFrom: date,
  validUntil: date,
  reviewedFiles: z.array(cognitiveAbilityRightsFileSchema.extend({ evidenceSha256: cognitiveAbilityDigest })).min(1).max(8192),
}).strict()
type RightsEvidence = z.infer<typeof cognitiveAbilityRightsEvidenceSchema>
type File = z.infer<typeof cognitiveAbilityRightsFileSchema>

export type CognitiveAbilityRightsApproval = Readonly<{
  rightsVersion: CognitiveAbilityVersionRef
  bankVersion: CognitiveAbilityVersionRef
  uses: readonly CognitiveAbilityUse[]
  entryTypes: readonly CognitiveAbilityBinding['entryType'][]
  locales: readonly string[]
  validFrom: string
  validUntil: string
}>

/** Run during publication. Both arguments are resolved by the server from
 * the exact bank and independently approved evidence, including permission to
 * display and score each file in the stated deployment scope.
 */
export function compileCognitiveAbilityRightsApproval({
  bankVersion, bankFiles, approvedEvidence,
}: {
  bankVersion: CognitiveAbilityVersionRef
  bankFiles: readonly File[]
  approvedEvidence: RightsEvidence
}): CognitiveAbilityRightsApproval {
  const evidence = cognitiveAbilityRightsEvidenceSchema.parse(approvedEvidence)
  const actual = new Map(bankFiles.map(file => [file.fileId, file.sha256]))
  const review = new Map(evidence.reviewedFiles.map(file => [file.fileId, file.sha256]))
  if (!bankFiles.length || actual.size !== bankFiles.length || review.size !== evidence.reviewedFiles.length
    || actual.size !== review.size || bankFiles.some(file => review.get(file.fileId) !== file.sha256)
    || canonicalHash(bankVersion) !== canonicalHash(evidence.bankVersion)
    || Date.parse(evidence.validFrom) >= Date.parse(evidence.validUntil)) {
    throw new Error('Cognitive ability rights evidence does not cover the exact bank files')
  }
  const { reviewKey, reviewVersion, reviewedFiles, ...scope } = evidence
  const normalized = {
    ...scope,
    uses: [...new Set(scope.uses)].sort(),
    entryTypes: [...new Set(scope.entryTypes)].sort(),
    locales: [...new Set(scope.locales)].sort(),
  }
  const files = [...reviewedFiles].sort((left, right) =>
    left.fileId === right.fileId ? 0 : left.fileId < right.fileId ? -1 : 1)
  return retainImmutableCanonicalValue({
    ...normalized,
    rightsVersion: { key: reviewKey, version: reviewVersion, sha256: canonicalHash({ reviewKey, reviewVersion, ...normalized, reviewedFiles: files }) },
  })
}

/** Check already compiled authority. Current approval must be loaded from
 * the same verified source as the slot during admission.
 */
export function hasCognitiveAbilityRights(input: {
  binding: Pick<CognitiveAbilityBinding, 'bankVersion' | 'rightsVersion' | 'entryType' | 'locale'>
  use: CognitiveAbilityUse
  rights: CognitiveAbilityRightsApproval | null
  now: Date
}): boolean {
  const { binding, use, rights, now } = input
  return rights !== null
    && rights.uses.includes(use) && rights.entryTypes.includes(binding.entryType) && rights.locales.includes(binding.locale)
    && Date.parse(rights.validFrom) <= now.getTime() && now.getTime() < Date.parse(rights.validUntil)
    && rights.bankVersion.key === binding.bankVersion.key && rights.bankVersion.version === binding.bankVersion.version
    && rights.bankVersion.sha256 === binding.bankVersion.sha256
    && rights.rightsVersion.key === binding.rightsVersion.key && rights.rightsVersion.version === binding.rightsVersion.version
    && rights.rightsVersion.sha256 === binding.rightsVersion.sha256
}
