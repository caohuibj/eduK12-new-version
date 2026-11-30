import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { canonicalHash, canonicalJsonBytes, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { cognitiveAbilityDigest, cognitiveAbilityVersionRefSchema } from '../contract/freeze'
import { cognitiveAbilitySchoolConsentVersion } from '../contract/school-consent'
import { cognitiveAbilityTeacherConsentVersion } from '../contract/teacher-consent'
import { cognitiveAbilityAgeBandForMonths } from '../contract/manifest'
import { cognitiveAbilityRightsEvidenceSchema, cognitiveAbilityRightsFileSchema } from '../contract/rights'
import { cognitiveAbilityPlanSelection, selectCognitiveAbilityBattery } from './battery-plan'

const id = z.string().guid()
const key = cognitiveAbilityVersionRefSchema.shape.key
const timestamp = z.string().datetime()
const abilityItem = z.object({
  itemId: id,
  slotKey: key,
  profileArtifactHash: cognitiveAbilityDigest,
  letterLiteracyEvidenceSha256: cognitiveAbilityDigest.optional(),
  bankVersion: cognitiveAbilityVersionRefSchema,
  formVersion: cognitiveAbilityVersionRefSchema,
  rubricVersion: cognitiveAbilityVersionRefSchema.nullable(),
  practiceItemIds: z.array(key).max(6),
  itemIds: z.array(key).min(1).max(1024),
  permutation: z.array(z.number().int().nonnegative()).min(1).max(1024),
  optionsPermutation: z.array(z.object({
    itemId: key,
    optionIds: z.array(key).min(2).max(32),
    permutation: z.array(z.number().int().nonnegative()).min(2).max(32),
  }).strict()).max(1030),
  bankFiles: z.array(cognitiveAbilityRightsFileSchema).min(1).max(8192),
  rightsApproval: cognitiveAbilityRightsEvidenceSchema,
}).strict()

const review = z.object({
  schemaVersion: z.literal(1),
  status: z.literal('PUBLISHED'),
  entryType: z.enum(['SCHOOL', 'TEACHER']),
  organizationId: id,
  recipientId: id,
  compositeId: id,
  assignmentId: id,
  subjectId: id,
  examinerId: id.optional(),
  selection: cognitiveAbilityPlanSelection,
  batteryVersion: cognitiveAbilityVersionRefSchema.shape.version,
  blueprintHash: cognitiveAbilityDigest,
  expertReviewHash: cognitiveAbilityDigest,
  reviewFrom: timestamp,
  reviewUntil: timestamp,
  purpose: z.enum(['EDUCATIONAL_USE', 'CONTROLLED_RESEARCH']),
  ageMonths: z.number().int().safe().min(48),
  ageVerifiedMonth: z.string().regex(/^[0-9]{4}-(?:0[1-9]|1[0-2])$/),
  deviceMode: z.enum(['DESKTOP', 'TABLET', 'PHYSICAL']),
  locale: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,4}$/),
  consent: z.object({
    version: key,
    hash: cognitiveAbilityDigest,
    assentConsentId: id.optional(),
    observerConsentHash: cognitiveAbilityDigest.optional(),
    guardianConsentId: id.nullable(),
    guardianHash: cognitiveAbilityDigest.nullable(),
  }).strict(),
  slots: z.array(abilityItem).min(1).max(24),
}).strict()

const outer = z.object({
  payload: z.unknown(),
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
}).strict()

type Payload = z.infer<typeof review>
export type CognitiveAbilityEducationReview = Readonly<{ payload: Readonly<Payload>; ageMonthsAtStart: number; reviewHash: string }>
export type CognitiveAbilityEducationReviewScope = Pick<Payload, 'entryType' | 'organizationId' | 'recipientId' | 'compositeId' | 'assignmentId' | 'subjectId' | 'examinerId'>
const verified = new WeakSet<object>()
const maxBytes = 512 * 1024

export const cognitiveAbilityEducationReviewSigningBytes = (value: unknown) =>
  canonicalJsonBytes({ domain: 'EDUK12_COGNITIVE_ABILITY_EDUCATION_REVIEW_V1', payload: value })

/** This validates expert and rights evidence for a controlled exact pilot.
 * Current entry grant, original source, assignment, consent and file material
 * remain separate checks performed by the entry adapter.
 */
export function verifyCognitiveAbilityEducationReview(input: {
  envelope: unknown
  key: KeyObject
  scope: CognitiveAbilityEducationReviewScope
  now: Date
}): CognitiveAbilityEducationReview | null {
  const { key: reviewerKey, scope, now } = input
  if (reviewerKey.type !== 'public' || reviewerKey.asymmetricKeyType !== 'ed25519' || !Number.isFinite(now.getTime())) return null
  const parsed = outer.safeParse(input.envelope)
  if (!parsed.success) return null
  const { payload: raw, signature } = parsed.data
  const result = review.safeParse(raw)
  if (!result.success) return null
  const payload = result.data
  const bytes = Buffer.from(signature, 'base64url')
  if (bytes.length !== 64 || bytes.toString('base64url') !== signature
    || !verify(null, cognitiveAbilityEducationReviewSigningBytes(payload), reviewerKey, bytes)) return null
  const [verifiedYear, verifiedMonth] = payload.ageVerifiedMonth.split('-').map(Number)
  const elapsedMonths = (now.getUTCFullYear() - verifiedYear) * 12 + now.getUTCMonth() + 1 - verifiedMonth
  const ageMonthsAtStart = payload.ageMonths + elapsedMonths
  if (scope.entryType !== payload.entryType || scope.organizationId !== payload.organizationId
    || scope.recipientId !== payload.recipientId || scope.compositeId !== payload.compositeId
    || scope.assignmentId !== payload.assignmentId || scope.subjectId !== payload.subjectId || scope.examinerId !== payload.examinerId
    || Date.parse(payload.reviewFrom) > now.getTime() || Date.parse(payload.reviewUntil) <= now.getTime()
    || elapsedMonths < 0 || cognitiveAbilityAgeBandForMonths(ageMonthsAtStart) !== payload.selection.ageBand
    || Boolean(payload.consent.guardianConsentId) !== Boolean(payload.consent.guardianHash)) return null
  const minor = ageMonthsAtStart < 216
  const { examinerId, consent, entryType, deviceMode, purpose } = payload
  if ((entryType === 'TEACHER' && (minor || consent.version !== cognitiveAbilityTeacherConsentVersion || consent.assentConsentId || examinerId))
    || (entryType === 'SCHOOL' && (consent.version !== cognitiveAbilitySchoolConsentVersion
      || !consent.assentConsentId || purpose !== 'EDUCATIONAL_USE'))
    || Boolean(examinerId) !== Boolean(consent.observerConsentHash) || (examinerId && examinerId === payload.subjectId)
    || (deviceMode === 'PHYSICAL' && !examinerId) || minor !== Boolean(consent.guardianConsentId)) return null
  try {
    const battery = selectCognitiveAbilityBattery(payload.selection)
    if (payload.batteryVersion !== battery.batteryVersion || payload.blueprintHash !== battery.blueprintHash
      || new Set(payload.slots.map(slot => slot.itemId)).size !== payload.slots.length
      || payload.slots.length !== battery.slots.length
      || payload.slots.some((slot, index) => slot.slotKey !== battery.slots[index].slotKey
        || (Boolean(slot.letterLiteracyEvidenceSha256) !== (slot.slotKey === 'T15')))) return null
  } catch {
    return null
  }
  const receipt = retainImmutableCanonicalValue({ payload, ageMonthsAtStart, reviewHash: canonicalHash(payload) })
  verified.add(receipt)
  return receipt
}

export function isVerifiedCognitiveAbilityEducationReview(value: CognitiveAbilityEducationReview): boolean {
  return verified.has(value)
}

/** Exact assignment path in an operator-managed private directory. Missing
 * configuration or review must leave new admissions closed. */
export async function loadCognitiveAbilityEducationReview(scope: CognitiveAbilityEducationReviewScope, now: Date) {
  const directory = process.env.COGNITIVE_ABILITY_PRIVATE_REVIEW_DIR
  const publicKey = process.env.COGNITIVE_ABILITY_REVIEW_PUBLIC_KEY
  if (!directory || !publicKey || !id.safeParse(scope.assignmentId).success) return null
  try {
    const filename = join(directory, `${scope.entryType.toLowerCase()}-${scope.assignmentId}.json`)
    const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const stats = await handle.stat()
      if (!stats.isFile() || stats.size < 1 || stats.size > maxBytes) return null
      const data = Buffer.alloc(stats.size + 1)
      let offset = 0
      while (offset < data.length) {
        const { bytesRead } = await handle.read(data, offset, data.length - offset)
        if (bytesRead === 0) break
        offset += bytesRead
      }
      if (offset !== stats.size) return null
      const envelope: unknown = JSON.parse(data.subarray(0, offset).toString('utf8'))
      return verifyCognitiveAbilityEducationReview({ envelope, scope, now, key: createPublicKey(publicKey) })
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}
