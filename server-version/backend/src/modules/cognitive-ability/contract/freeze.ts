import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import type { StandardCombinationEntryProduct } from '../../assessment-governance/tool-entry-policy'
import {
  cognitiveAbilityAgeBandForMonths,
  cognitiveAbilityAgeBands,
  cognitiveAbilityProductIds,
  cognitiveAbilityProducts,
  cognitiveAbilityProductSupportsTask,
  cognitiveAbilityTaskIds,
} from './manifest'

export const cognitiveAbilityDigest = z.string().regex(/^[a-f0-9]{64}$/)
const exactVersion = z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/).max(32)
const configVersion = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/)
const stableKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)

export const cognitiveAbilityEntryTypes = ['SCHOOL', 'TRAINING', 'TEACHER', 'SURVEY'] as const satisfies readonly StandardCombinationEntryProduct[]
export const cognitiveAbilityAssessorModes = ['SELF', 'EXAMINER', 'DEMONSTRATION'] as const
export const cognitiveAbilityDeviceModes = ['DESKTOP', 'TABLET', 'PHONE', 'PHYSICAL'] as const

export const cognitiveAbilityVersionRefSchema = z.object({
  key: stableKey,
  version: exactVersion,
  sha256: cognitiveAbilityDigest,
}).strict()
export type CognitiveAbilityVersionRef = z.infer<typeof cognitiveAbilityVersionRefSchema>
export const nativeProtocolRefSchema = cognitiveAbilityVersionRefSchema.extend({
  key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,191}$/),
})

export const cognitiveAbilityConfigIdentitySchema = z.object({
  configId: stableKey,
  testType: stableKey,
  configVersion,
  engineVersion: exactVersion,
  scoringVersion: exactVersion,
  reportVersion: exactVersion,
  profile: z.enum(['experience', 'standard', 'research']),
}).strict()
export type CognitiveAbilityConfigIdentity = z.infer<typeof cognitiveAbilityConfigIdentitySchema>

const cognitiveAbilityGuardianConsentSchema = z.object({
  consentId: z.string().guid(),
  consentHash: cognitiveAbilityDigest,
  relationshipId: z.string().guid(),
}).strict()
export type CognitiveAbilityGuardianConsent = z.infer<typeof cognitiveAbilityGuardianConsentSchema>

const schoolParticipationSchema = z.object({
  consentId: z.string().guid(),
  consentHash: cognitiveAbilityDigest,
  examinerGrantHash: cognitiveAbilityDigest.nullable(),
}).strict()
export type CognitiveAbilitySchoolParticipation = z.infer<typeof schoolParticipationSchema>


const cognitiveAbilityBindingObject = z.object({
  productId: z.enum(cognitiveAbilityProductIds),
  batteryVersion: exactVersion,
  taskId: z.enum(cognitiveAbilityTaskIds),
  ageBand: z.enum(cognitiveAbilityAgeBands),
  ageMonths: z.number().int().safe().min(48).nullable(),
  entryType: z.enum(cognitiveAbilityEntryTypes),
  assignedConfigIdentity: cognitiveAbilityConfigIdentitySchema,
  bankVersion: cognitiveAbilityVersionRefSchema,
  formVersion: cognitiveAbilityVersionRefSchema,
  // Refers to the native ProtocolDefinition. sha256 is computeProtocolSignature(protocol).
  protocolVersion: nativeProtocolRefSchema,
  rightsVersion: cognitiveAbilityVersionRefSchema,
  rubricVersion: cognitiveAbilityVersionRefSchema.nullable(),
  calibrationVersion: cognitiveAbilityVersionRefSchema.nullable(),
  normVersion: cognitiveAbilityVersionRefSchema.nullable(),
  compositeVersion: cognitiveAbilityVersionRefSchema.nullable(),
  reportVersion: cognitiveAbilityVersionRefSchema,
  practiceItemIds: z.array(stableKey).max(6),
  itemIds: z.array(stableKey).min(1).max(1024),
  permutation: z.array(z.number().int().nonnegative()).min(1).max(1024),
  optionsPermutation: z.array(z.object({
    itemId: stableKey,
    optionIds: z.array(stableKey).min(2).max(32),
    permutation: z.array(z.number().int().nonnegative()).min(2).max(32),
  }).strict()).max(1030),
  deviceMode: z.enum(cognitiveAbilityDeviceModes),
  assessorMode: z.enum(cognitiveAbilityAssessorModes),
  locale: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,4}$/),
  consentVersion: stableKey,
  letterLiteracyEvidenceSha256: cognitiveAbilityDigest.optional(),
  guardianConsent: cognitiveAbilityGuardianConsentSchema.optional(),
  schoolParticipation: schoolParticipationSchema.optional(),
  permissionHash: cognitiveAbilityDigest,
}).strict()

type BindingValues = z.infer<typeof cognitiveAbilityBindingObject>
type FormValues = Pick<BindingValues, 'bankVersion' | 'practiceItemIds' | 'itemIds' | 'permutation' | 'optionsPermutation'>

export function cognitiveAbilityFormDigest(form: FormValues): string {
  const { bankVersion, practiceItemIds, itemIds, permutation, optionsPermutation } = form
  return canonicalHash({ bankVersion, practiceItemIds, itemIds, permutation, optionsPermutation })
}

function isExactPermutation(permutation: readonly number[], length: number): boolean {
  return permutation.length === length && new Set(permutation).size === length && permutation.every(index => index < length)
}

function validateBinding(binding: BindingValues, context: z.RefinementCtx): void {
  const issue = (path: keyof BindingValues, message: string) =>
    context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
  if (binding.ageMonths !== null && cognitiveAbilityAgeBandForMonths(binding.ageMonths) !== binding.ageBand) {
    issue('ageMonths', 'Frozen age does not match its band')
  }
  if (binding.letterLiteracyEvidenceSha256 && binding.taskId !== 'T15') {
    issue('letterLiteracyEvidenceSha256', 'Letter-literacy evidence is limited to T15')
  }
  if (binding.schoolParticipation && (binding.entryType !== 'SCHOOL'
    || (binding.assessorMode === 'EXAMINER') !== Boolean(binding.schoolParticipation.examinerGrantHash))) {
    issue('schoolParticipation', 'School participation must match the assigned delivery role')
  }
  if (binding.guardianConsent && (binding.entryType !== 'SCHOOL' || !['A0', 'A1', 'A2', 'A3', 'A4'].includes(binding.ageBand))) {
    issue('guardianConsent', 'Guardian consent is limited to an assigned School minor')
  }
  if (binding.reportVersion.version !== binding.assignedConfigIdentity.reportVersion) {
    issue('reportVersion', 'Task report version must match the exact configuration identity')
  }
  const formItemIds = new Set([...binding.practiceItemIds, ...binding.itemIds])
  if (formItemIds.size !== binding.practiceItemIds.length + binding.itemIds.length) {
    issue('itemIds', 'Practice and formal item IDs must be unique and disjoint')
  }
  if (!isExactPermutation(binding.permutation, binding.itemIds.length)) {
    issue('permutation', 'Form order must contain each formal item index exactly once')
  }
  if (new Set(binding.optionsPermutation.map(row => row.itemId)).size !== binding.optionsPermutation.length
    || binding.optionsPermutation.some(row => !formItemIds.has(row.itemId)
      || new Set(row.optionIds).size !== row.optionIds.length
      || !isExactPermutation(row.permutation, row.optionIds.length))) {
    issue('optionsPermutation', 'Each choice order must match unique option IDs of one item on the form')
  }
  if (cognitiveAbilityFormDigest(binding) !== binding.formVersion.sha256) {
    issue('formVersion', 'Form digest does not match the bank and frozen order')
  }
}

export const cognitiveAbilityBindingSchema = cognitiveAbilityBindingObject.superRefine(validateBinding)
export type CognitiveAbilityBinding = z.infer<typeof cognitiveAbilityBindingSchema>

const frozenSchema = cognitiveAbilityBindingObject.extend({
  schemaVersion: z.literal(1),
  bindingHash: cognitiveAbilityDigest,
}).superRefine(validateBinding)

export type FrozenCognitiveAbilityBinding = z.infer<typeof frozenSchema>

/** Bind a precompiled bank/form and the exact server-resolved configuration.
 * The caller obtains authorization within the existing START transaction.
 */
export function freezeCognitiveAbilityBinding(value: unknown): FrozenCognitiveAbilityBinding {
  const binding = cognitiveAbilityBindingSchema.parse(value)
  const product = cognitiveAbilityProducts[binding.productId]
  if (product.batteryVersion !== binding.batteryVersion
    || !cognitiveAbilityProductSupportsTask(binding.productId, binding.ageBand, binding.taskId)) {
    throw new Error('Unknown or inapplicable cognitive ability product binding')
  }
  const unsigned = { schemaVersion: 1 as const, ...binding }
  return retainImmutableCanonicalValue({ ...unsigned, bindingHash: canonicalHash(unsigned) })
}

/** Null is the explicit compatibility result for snapshots predating this field.
 * A populated field must always validate, even after a release is closed.
 */
export function parseFrozenCognitiveAbilityBinding(value: unknown): FrozenCognitiveAbilityBinding | null {
  if (value == null) return null
  const parsed = frozenSchema.parse(value)
  const { bindingHash, ...unsigned } = parsed
  if (canonicalHash(unsigned) !== bindingHash) throw new Error('Cognitive ability binding hash mismatch')
  return retainImmutableCanonicalValue(parsed)
}

/** Metadata suitable for an authorized authoring/report surface. */
export function projectCognitiveAbilityBindingMetadata(binding: FrozenCognitiveAbilityBinding) {
  const { productId, batteryVersion, taskId, ageBand, entryType, assessorMode, deviceMode, locale, reportVersion, bindingHash } = binding
  return {
    productId, batteryVersion, taskId, ageBand, entryType, assessorMode, deviceMode, locale,
    reportVersion: reportVersion.version, bindingHash, practiceCount: binding.practiceItemIds.length, formalCount: binding.itemIds.length,
  }
}
