import { assertOrdinarySelfWholeBound, ordinarySelfWholeAccessQuery, type OrdinarySelfWholeProduct } from '../assessment-run/ordinarySelfWholeAccess'
import type { RuntimeConsentAssignment } from '../assessment-relational/runtime-consent'
import {acceptedStudyReceipt,assertCurrentStudyPrincipal,withStudyPrincipalReadBatch,type AcceptedStudyReceipt} from '../anonymous-study/admission-principal'
import { applyTrainingAttemptScope, hasTrainingVariantMetadata } from './training-variant-scope'
import {readTrainingTimingSnapshot,normalizeTrainingScaleTiming,type TrainingTimingSnapshot} from '../assessment-runtime/training-scale-timing'
import { BoundedArtifactCache } from '../assessment-runtime/bounded-artifact-cache'
import { publicTemplateHash } from '../assessment-runtime/public-templates'
import { withSharedControlContext, storeSharedWholeValidation, loadSharedWholeValidation } from '../assessment-runtime/shared-control-records'
import { compactAssessmentStorageEnabled } from '../assessment-runtime/compact-field-codec'
import { packWholeRawEnvelope, unpackWholeRawEnvelope } from '../assessment-runtime/compact-raw'
import { rememberWholeReportFeedbackHint, readWholeReportFeedbackHint, type ReportFeedbackProfile } from '../../services/reportFeedbackHints'
import {
  beginReportReadyWait,
  prepareReportReadyNotifications,
  REPORT_READY_MAX_WAIT_MS,
  reportReadyNotificationSequence,
  reportReadyWaitAvailable,
} from '../../services/reportReadyNotifications'
import { markAssessmentTimeline, assessmentTimelineSpan, traceAssessmentPhase, traceAssessmentPhaseSync } from '../../services/runtimeObservability'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { Prisma, type CompositeReportJob } from '@prisma/client'
import { prisma } from '../../config/database'
import { acceptsAsyncCompositeReport, acceptsBundleWholeAdmission, acceptsEducationWholeMaterialization, isEducationWholeAttempt, assessmentReportConfig } from '../../config/assessmentReports'
import { finalScaleSubmitSchema } from '../../services/scale-final-submit.schema'
import { InstrumentFinalSubmitError, assertCanonicalSubmissionPayloadSize, prepareCanonicalSubmission, stableSubmissionJson } from '../../services/instrumentFinalSubmit'
import { withWholeSubmitAdmission } from '../../services/wholeSubmitAdmission'
import * as wholeSubmissionPriority from '../../services/wholeSubmissionPriority'
import { loadFrozenActiveSlotSet, formSectionSlotKey } from '../assessment-runtime/slot-set'
import { encryptUnifiedRuntimePayload, decryptUnifiedRuntimePayload } from '../assessment-runtime/security'
import { admitWholeReceiptStorage, recordWholeReceiptStored, detachedWholeReceiptsEnabled } from '../assessment-runtime/whole-receipt-storage'
import { REPORT_PARENT_SELECT, storeWholeQuestionnaireValidation, registerWholeQuestionnaireReceipt, type WholeQuestionnaireReceipt, assertReportJobIdentity } from '../assessment-runtime/report-outbox.service'
import { UNIFIED_SCALE_CHILD_ADMISSION_SELECT, ensureScaleAdmissionAtDelivery, batchEnsureScaleAdmissionsAtDelivery, loadScaleAdmissionRuntime } from '../scale/scale-admission.service'
import { assertUnifiedScaleDelivery, submitUnifiedScaleAssessmentFinal, submitUnifiedScaleCollectionBatch } from '../scale/unified-final-submit.service'
import { preloadFrozenReferenceDb } from '../assessment-runtime/reference-binding'
import { runnerDefinition } from '../scale/scale-definition'
import { publicTrainingFormDefinition } from '../assessment-runtime/typed-form'
import { formSectionIdentityHash } from '../assessment-runtime/attempt-runtime'
import { compositeFormSectionRuntimeDefinition, compositeSectionHasContext } from './composite.service'
import { verifyWholeFormSectionsAtReceipt, materializeWholeFormSections } from '../assessment-runtime/whole-form-materialization.service'

const encryptWholeRawPayload = (value: unknown): string => encryptUnifiedRuntimePayload(compactAssessmentStorageEnabled() ? packWholeRawEnvelope(value) : value)

const unitSchema = finalScaleSubmitSchema.omit({ submissionId: true, attemptEpoch: true, contextSnapshotHash: true })
  .extend({ itemId: z.string().min(1).max(200) })

const formAnswerItemSchema = z.object({
  formItemId: z.string().min(1).max(200),
  value: z.unknown(),
  otherText: z.string().optional(),
})

const formSectionAnswerSchema = z.object({
  sectionId: z.string().min(1).max(200),
  definitionHash: z.string().min(16).max(200),
  answers: z.array(formAnswerItemSchema),
})

export const wholeQuestionnaireSubmitSchema = z.object({
  submissionId: z.string().min(16).max(200), attemptEpoch: z.number().int().min(1),
  slotSetHash: z.string().regex(/^[a-f0-9]{64}$/), contextSnapshotHash: z.string().max(200).nullable(),
  units: z.array(unitSchema).max(32),
  formAnswers: z.array(formSectionAnswerSchema).optional(),
}).strict().refine(value => value.units.length > 0 || (value.formAnswers?.length ?? 0) > 0, { message: '整份问卷没有可提交的内容' })
export type WholeQuestionnaireSubmitInput = z.infer<typeof wholeQuestionnaireSubmitSchema>
type Principal = { userId?: string; recoveryTokenHash?: string }
export type WholeReceiptExecution = { submissionId: string; payloadHash: string; leaseToken: string; acceptedAtMs: number; studyReceipt?:AcceptedStudyReceipt }
type CommittedScaleBatch = NonNullable<Awaited<ReturnType<typeof submitUnifiedScaleCollectionBatch>>>
/** Invocation-scoped verified scientific data; never an authorization cache. */
export type WholeQuestionnaireReportContext = {
  attemptId: string; attemptEpoch: number; slotSetHash: string; contextHash: string | null;
  units: ReadonlyMap<string, { attemptEpoch: number; runtimeSnapshotEncrypted: string;
    runtime: Awaited<ReturnType<typeof loadScaleAdmissionRuntime>> }>;
  committed?: { submissionId: string; leaseToken: string;
    parent: ReturnType<typeof copyWholeCommittedReportParent> };
}


const wholeParentSelect = {
  ...REPORT_PARENT_SELECT, userId: true, recoveryTokenHash: true,
  trainingTimingSnapshot: true, participantKey: true, trainingVariantAllocationEncrypted: true, trainingFlowSnapshotEncrypted:true,trainingFlowSnapshotHash:true,trainingFlowPathEncrypted:true,trainingFlowPathHash:true,trainingVariantAllocationHash:true,
  contextSnapshotEncrypted: true, frozenActiveSlotSetEncrypted: true,
  compositeAssessment: { select: { id: true, productKind: true, reportPackageKey: true, analysisProtocolKey: true,
    creationKey: true,
    publishedAt: true, trainingVariantDraft: true, trainingVariantFrozen: true, trainingFlowDraft:true,trainingFlowFrozen:true,trainingFlowDigest:true,trainingVariantDigest:true,
    items: true, formSections: { include: {items: true} } } },
  scaleAssessments: { select: { ...UNIFIED_SCALE_CHILD_ADMISSION_SELECT,
    scale: { select: { ...UNIFIED_SCALE_CHILD_ADMISSION_SELECT.scale.select, instruction: true } } } },
} as const
// Worker-only superset: a single read supplies frozen admission, aggregate
// metadata and collection rendering. Both paths include frozen variant binding.
export const wholeReportParentSelect = {
  ...wholeParentSelect, anonymousCode: true, totalTime: true, startedAt: true,
  compositeAssessmentId:true,trainingContentBinding:true,trainingContentBindingHash:true,
  trainingReferenceBinding:true,trainingReferenceBindingHash:true,
  trainingFeedbackSnapshotHash:true,
  trainingContentInterpretationEncrypted:true,trainingContentInterpretationHash:true,
  formSectionAttempts: {select:{sectionId:true,attemptEpoch:true,status:true,taskSatisfaction:true}},
  completedItems: true, compiledBundleRuntimeHash: true,
  formAnswers: { select: { itemId: true, value: true } },
  compositeAssessment: { select: {
    id: true, name: true, createdBy:true, productKind: true, reportPackageKey: true, analysisProtocolKey: true,
    status: true, updatedAt: true, creationKey: true, trainingFeedbackPolicyHash: true,
    trainingContentSnapshotHash: true,
    publishedAt: true, trainingVariantDraft: true, trainingVariantFrozen: true, trainingFlowDraft:true,trainingFlowFrozen:true,trainingFlowDigest:true,trainingVariantDigest:true,
    reportPackageVersion: true, reportPackageProfile: true, reportPackageSnapshotEncrypted: true,
    items: { orderBy: { position: 'asc' }, include: {
      scale: { select: { id: true, code: true, name: true, instrumentVersion: true, instrumentClass: true, status: true, instruction: true } },
    } },
    formSections: { orderBy: { position: 'asc' }, select: {
      id: true, title: true, description: true, position: true, contextSection: true,
      items: { orderBy: [{ formSectionPosition: 'asc' }, { position: 'asc' }], select: {
        id: true, formType: true, formLabel: true, formPlaceholder: true, formOptions: true, formDefinition: true, formPolicy: true,
        contextKey: true, required: true, position: true, formSectionPosition: true,
      } },
    } },
  } },
} satisfies Prisma.CompositeAssessmentAttemptSelect
type WholeReportParent = Prisma.CompositeAssessmentAttemptGetPayload<{ select: typeof wholeReportParentSelect }>

const {
  compositeAttempt: _omitChildParentForWorker,
  scale: _omitChildScaleForWorker,
  ...workerScaleChildCoreSelect
} = UNIFIED_SCALE_CHILD_ADMISSION_SELECT

const workerSlimReportParentSelect = {
  ...REPORT_PARENT_SELECT,
  userId: true,
  recoveryTokenHash: true,
  trainingTimingSnapshot: true,
  participantKey: true,
  trainingVariantAllocationEncrypted: true,
  trainingFlowSnapshotEncrypted: true,
  trainingFlowSnapshotHash: true,
  trainingFlowPathEncrypted: true,
  trainingFlowPathHash: true,
  trainingVariantAllocationHash: true,
  contextSnapshotEncrypted: true,
  frozenActiveSlotSetEncrypted: true,
  anonymousCode: true,
  totalTime: true,
  startedAt: true,
  compositeAssessmentId: true,
  trainingContentBinding: true,
  trainingContentBindingHash: true,
  trainingReferenceBinding: true,
  trainingReferenceBindingHash: true,
  trainingFeedbackSnapshotHash: true,
  trainingContentInterpretationEncrypted: true,
  trainingContentInterpretationHash: true,
  completedItems: true,
  compiledBundleRuntimeHash: true,
  compositeAssessment: { select: { id: true, status: true, updatedAt: true, publishedAt: true, trainingContentSnapshotHash: true } },
  scaleAssessments: { select: workerScaleChildCoreSelect },
} as const

const WORKER_PUBLISHED_COMPOSITE_CACHE_TTL_MS = 30_000
type CachedWorkerComposite = {
  compositeAssessment: WholeReportParent['compositeAssessment']
  scaleById: Map<string, NonNullable<WholeReportParent['scaleAssessments'][number]['scale']>>
  expiresAt: number
}
const workerPublishedCompositeCache = new BoundedArtifactCache<CachedWorkerComposite>(64, 4 * 1024 * 1024)
let workerPublishedCompositeCacheHasEntries = false
const workerCompositeCacheKey = (id: string, updatedAt: Date, snapshotHash?: string | null): string =>
  `${id}:${updatedAt.getTime()}:${snapshotHash ?? ''}`

const hydrateWorkerScaleChildren = (parent: any, scaleById: Map<string, any>) => {
  const compositeAttemptRef = {
    id: parent.id,
    status: parent.status,
    assignmentRef: parent.assignmentRef,
    respondentType: parent.respondentType ?? 'SELF',
    asyncReportEpoch: parent.asyncReportEpoch,
    trainingContentBindingHash: parent.trainingContentBindingHash ?? null,
    trainingReferenceBindingHash: parent.trainingReferenceBindingHash ?? null,
    trainingFeedbackSnapshotHash: parent.trainingFeedbackSnapshotHash ?? null,
    trainingFlowSnapshotEncrypted: parent.trainingFlowSnapshotEncrypted ?? null,
    trainingFlowSnapshotHash: parent.trainingFlowSnapshotHash ?? null,
    trainingFlowPathEncrypted: parent.trainingFlowPathEncrypted ?? null,
    trainingFlowPathHash: parent.trainingFlowPathHash ?? null,
    trainingVariantAllocationEncrypted: parent.trainingVariantAllocationEncrypted ?? null,
    trainingVariantAllocationHash: parent.trainingVariantAllocationHash ?? null,
    compositeAssessment: parent.compositeAssessment,
  }
  const hydrated = []
  for (const child of parent.scaleAssessments ?? []) {
    const scale = child.scale ?? scaleById.get(child.scaleId)
    if (!scale) return null
    hydrated.push({
      ...child,
      scale,
      compositeAttempt: child.compositeAttempt ?? compositeAttemptRef,
    })
  }
  return hydrated
}

const loadWorkerReportParent = async (attemptId: string, hasFormAnswers: boolean): Promise<WholeReportParent | null> => {
  if (!hasFormAnswers && workerPublishedCompositeCacheHasEntries) {
    const slim = await prisma.compositeAssessmentAttempt.findUnique({
      where: { id: attemptId },
      select: workerSlimReportParentSelect,
    }) as any
    if (!slim) return null
    // Guard against partial test mocks that already returned a full parent shape.
    if (Array.isArray(slim.compositeAssessment?.items)) return slim as WholeReportParent
    const comp = slim.compositeAssessment
    if (comp?.id && comp.status === 'PUBLISHED' && comp.publishedAt && comp.updatedAt instanceof Date) {
      const cached = workerPublishedCompositeCache.get(workerCompositeCacheKey(comp.id, comp.updatedAt, comp.trainingContentSnapshotHash))
      if (cached && cached.expiresAt > Date.now()) {
        const merged = {
          ...slim,
          compositeAssessment: cached.compositeAssessment,
          formSectionAttempts: [],
          formAnswers: [],
        }
        const scaleAssessments = hydrateWorkerScaleChildren(merged, cached.scaleById)
        if (scaleAssessments) {
          return { ...merged, scaleAssessments } as WholeReportParent
        }
      }
    }
  }
  const full = await prisma.compositeAssessmentAttempt.findUnique({
    where: { id: attemptId },
    select: {
      ...wholeReportParentSelect,
      scaleAssessments: {
        select: {
          ...workerScaleChildCoreSelect,
          scale: { select: { ...UNIFIED_SCALE_CHILD_ADMISSION_SELECT.scale.select, instruction: true } },
        },
      },
    },
  }) as any
  if (!full) return null
  const scaleById = new Map<string, any>()
  for (const child of full.scaleAssessments ?? []) {
    if (child.scale?.id) scaleById.set(child.scale.id, child.scale)
  }
  for (const item of full.compositeAssessment?.items ?? []) {
    if (item.scale?.id && !scaleById.has(item.scale.id)) scaleById.set(item.scale.id, item.scale)
  }
  const comp = full.compositeAssessment
  if (
    comp?.id
    && comp.status === 'PUBLISHED'
    && comp.publishedAt
    && comp.updatedAt instanceof Date
    && (comp.formSections?.length ?? 0) === 0
    && (comp.items?.length ?? 0) > 0
    && comp.items.every((item: any) => item.type === 'SCALE' && item.scale && item.scale.status === 'PUBLISHED')
    && comp.reportPackageKey == null
    && comp.analysisProtocolKey == null
  ) {
    const key = workerCompositeCacheKey(comp.id, comp.updatedAt, comp.trainingContentSnapshotHash)
    const existing = workerPublishedCompositeCache.get(key)
    if (!existing || existing.expiresAt <= Date.now()) {
      workerPublishedCompositeCache.set(key, {
        compositeAssessment: comp,
        scaleById,
        expiresAt: Date.now() + WORKER_PUBLISHED_COMPOSITE_CACHE_TTL_MS,
      }, 16_384)
      workerPublishedCompositeCacheHasEntries = true
    }
  }
  const hydrated = hydrateWorkerScaleChildren(full, scaleById)
  return (hydrated ? { ...full, scaleAssessments: hydrated } : full) as WholeReportParent
}

/** Keep the verified full publication in the internal committed carrier. Each
 * later shallow copy can then revalidate allocation/union identity rather than
 * treating an in-memory scope field as authority. Participant DTOs still use
 * loadParent's selected projection. */
export const copyWholeCommittedReportParent = (parent: WholeReportParent,
  scaleAssessments: CommittedScaleBatch['assessments'], committedScaleUnits?: CommittedScaleBatch['committedUnits']) => ({
  ...parent, scaleAssessments, cognitiveSessions: [] as [], situationalAttempts: [] as [], committedScaleUnits,
})

const failure = (message: string, status = 409) => new InstrumentFinalSubmitError('STALE_ATTEMPT', message, status)
const loadWholeDefinitionParent = (attemptId: string) => prisma.compositeAssessmentAttempt.findUnique({ where: { id: attemptId }, select: wholeParentSelect })
type WholeDefinitionParent = NonNullable<Awaited<ReturnType<typeof loadWholeDefinitionParent>>>
const loadParent = async (attemptId: string, principal: Principal, preloaded?: WholeReportParent | WholeDefinitionParent | { id: string } | null, receipt?:AcceptedStudyReceipt) => {
  if (preloaded && 'id' in preloaded && preloaded.id !== attemptId) throw failure('预加载的作答记录与请求不一致')
  const loaded = (preloaded as WholeDefinitionParent | null | undefined) ?? await loadWholeDefinitionParent(attemptId)
  if (!loaded) throw failure('问卷作答不存在', 404)
  let parent = loaded as WholeDefinitionParent
  const owned = principal.userId ? parent.userId === principal.userId
    : parent.userId === null && Boolean(principal.recoveryTokenHash && parent.recoveryTokenHash === principal.recoveryTokenHash)
  const accepted=receipt && await assertCurrentStudyPrincipal(prisma,{attemptId,userId:principal.userId,recoveryTokenHash:principal.recoveryTokenHash,attemptEpoch:parent.attemptEpoch,receipt})
  if (!accepted && !owned) throw failure('无权限操作此问卷', 403)
  if(parent.trainingFlowSnapshotHash!=null||parent.compositeAssessment.trainingFlowFrozen!=null)throw failure('条件流程必须按当前工具逐项提交')
  parent = await applyTrainingAttemptScope(parent) as typeof loaded
  if (parent.asyncReportEpoch !== parent.attemptEpoch && !acceptsAsyncCompositeReport(parent)
    && !acceptsBundleWholeAdmission(parent) && !acceptsEducationWholeMaterialization(parent)) throw failure('此问卷尚未启用整份交卷')
  if (!parent.frozenActiveSlotSetEncrypted || !parent.frozenActiveSlotSetHash) throw failure('问卷冻结内容缺失')
  const frozen = await loadFrozenActiveSlotSet(parent.frozenActiveSlotSetEncrypted)
  if (frozen.snapshotHash !== parent.frozenActiveSlotSetHash || frozen.attemptEpoch !== parent.attemptEpoch) throw failure('问卷冻结版本已改变')
  // Cognitive and situational tasks retain their own timed delivery protocols.
  const bundle = parent.compositeAssessment.productKind === 'ASSESSMENT_BUNDLE'
  if (frozen.slots.some(slot => (bundle || slot.required) && !['SCALE', 'FORM_SECTION'].includes(slot.unitType))) throw failure('整份交卷仅适用于量表和表单')
  const slots = frozen.slots.filter(slot => slot.required && slot.unitType === 'SCALE')
  const formSlots = frozen.slots.filter(slot => slot.required && slot.unitType === 'FORM_SECTION')
  if (slots.length > 32 || (slots.length === 0 && formSlots.length === 0)) throw failure('整份交卷的量表数量无效')
  const children = (await Promise.all(slots.map(async slot => {
    const child = parent.scaleAssessments.find(row => row.compositeItemId === slot.sourceBinding.compositeItemId)
    if (!child || child.attemptEpoch !== parent.attemptEpoch || child.runtimeGeneration !== 'UNIFIED_V1') throw failure('量表冻结记录不完整')
    const runtime = (await loadScaleAdmissionRuntime(child))
    if (!runtime.compiledRuntime.runtimeCapabilities.aggregateEligible || runtime.sourceDefinitionHash !== slot.sourceDefinitionIdentity.hash || runtime.instrumentKey !== slot.sourceDefinitionIdentity.key
      || runtime.instrumentVersion !== slot.sourceDefinitionIdentity.version || runtime.compiledRuntime.compiledRuntimeHash !== slot.sourceBinding.compiledRuntimeHash) throw failure('量表冻结绑定已改变')
    return { slot, child, runtime }
  })))
  return { parent, frozen, children }
}

type WholeRuleItem = { itemCode: string; required: boolean; values: Array<string | number> }
type WholeRules = { hash: string; definitionHash: string;
  itemCodes: readonly string[];
  byItem: Map<string, { position: number; required: boolean; values: Set<string> }>;
  requiredCount: number; bytes: number }
const wholeRules = new Map<string, WholeRules>()
let wholeRulesBytes = 0
const MAX_WHOLE_RULES = 128, MAX_WHOLE_RULE_BYTES = 8 * 1024 * 1024
const verifiedWholeValidationHashes = new BoundedArtifactCache<string>(2048, 256 * 1024)
const wholeValidationCacheKey = (encrypted: string): string => createHash('sha256').update(encrypted).digest('hex')
const rememberVerifiedWholeValidationHash = (encrypted: string, hash: string): void => {
  if (encrypted.length >= 48 && /^[a-f0-9]{64}$/.test(hash)) {
    verifiedWholeValidationHashes.set(wholeValidationCacheKey(encrypted), hash, 160)
  }
}
const readVerifiedWholeValidationHash = (encrypted: string): string | undefined => (
  encrypted.length >= 48 ? verifiedWholeValidationHashes.get(wholeValidationCacheKey(encrypted)) : undefined
)
const compileWholeRules = (definitionHash: string, items: WholeRuleItem[]): WholeRules => {
  const canonical = prepareCanonicalSubmission({ definitionHash, items })
  const known = wholeRules.get(canonical.hash)
  if (known) return known
  const itemCodes = Object.freeze(items.map(item => item.itemCode))
  const plan: WholeRules = { hash: canonical.hash, definitionHash,
    itemCodes,
    byItem: new Map(items.map((item, position) => [item.itemCode, { position, required: item.required,
      values: new Set(item.values.map(value => typeof value + ':' + String(value))) }])),
    requiredCount: items.filter(item => item.required).length, bytes: canonical.bytes }
  if (plan.bytes > MAX_WHOLE_RULE_BYTES) return plan
  while (wholeRules.size >= MAX_WHOLE_RULES || wholeRulesBytes + plan.bytes > MAX_WHOLE_RULE_BYTES) {
    const oldest = wholeRules.keys().next().value!
    wholeRulesBytes -= wholeRules.get(oldest)!.bytes; wholeRules.delete(oldest)
  }
  wholeRules.set(plan.hash, plan); wholeRulesBytes += plan.bytes
  return plan
}
export const clearWholeValidationRulesForTest = () => {
  if (process.env.NODE_ENV !== 'test') throw new Error('Test-only rule-cache reset')
  wholeRules.clear(); wholeRulesBytes = 0
  verifiedWholeValidationHashes.clear()
  workerPublishedCompositeCache.clear()
  workerPublishedCompositeCacheHasEntries = false
}
const ensureWholeRules = async (attemptId: string, principal: Principal, manifest: WholeValidationManifest,
  verifiedParent?: Awaited<ReturnType<typeof loadParent>>): Promise<WholeRules[]> => {
  const cached = manifest.units.map(unit => unit.rulesHash ? wholeRules.get(unit.rulesHash) : undefined)
  // Keep the exact in-memory plans for this request even if recovering one
  // cold unit evicts a different plan from the bounded process cache.
  const needsFrozenRuntime = manifest.schemaVersion === 2 && manifest.units.some((unit, i) => !unit.items && !cached[i])
  const frozen = needsFrozenRuntime ? verifiedParent ?? await loadParent(attemptId, principal) : undefined
  if (frozen) assertReportJobIdentity(frozen.parent, manifest.binding)
  return manifest.units.map((unit, i) => {
    const known = cached[i]
    if (known?.definitionHash === unit.definitionHash) return known
    if (unit.items && !unit.rulesHash) return compileWholeRules(unit.definitionHash, unit.items)
    const found = frozen?.children.find(({ child }) => child.id === unit.assessmentId && child.compositeItemId === unit.itemId)
    if (!found || found.runtime.legacyDefinitionHash !== unit.definitionHash) throw failure('整卷校验规则冻结绑定冲突')
    const sets = new Map(found.runtime.definition.responseSets.map(set => [set.key, set.options.map(option => option.value)]))
    const plan = compileWholeRules(unit.definitionHash, found.runtime.definition.items.map(item => ({
      itemCode: item.itemCode, required: Boolean(item.required), values: sets.get(item.responseSetKey)!,
    })))
    if (plan.hash !== unit.rulesHash) throw failure('整卷校验规则内容哈希冲突')
    return plan
  })
}

type StaticQuestionnaireUnitTemplate = {
  itemId: string
  itemIdJson: string
  scaleId: string
  scaleName: string
  instrumentVersion: string
  instruction: string | null
  definitionHash: string
  definitionHashJson: string
  presentationMode: 'ONE_BY_ONE' | 'ALL_AT_ONCE'
  runnerDefinition: ReturnType<typeof runnerDefinition>
  staticDeliveryUnit: {
    itemId: string
    definitionHash: string
    presentationMode: 'ONE_BY_ONE' | 'ALL_AT_ONCE'
    scale: {
      id: string
      name: string
      instruction: string | null
      instrumentVersion: string
      definition: ReturnType<typeof runnerDefinition>
    }
  }
  rule: { rulesHash: string } | { items: Array<{ itemCode: string; required: boolean; values: Array<string | number> }> }
  ruleItems: Array<{ itemCode: string; required: boolean; values: Array<string | number> }>
  canonicalRuleV1KeyValue: string
  canonicalRuleV2KeyValue: string
}

export type WholeQuestionnaireTemplateDto = {
  templateHash: string
  slotSetHash: string
  formSections: Array<any>
  units: Array<StaticQuestionnaireUnitTemplate['staticDeliveryUnit']>
}

export type WholeQuestionnaireBindingDto = {
  attemptId: string
  attemptEpoch: number
  slotSetHash: string
  contextSnapshotHash: string | null
  templateHash: string
  units: Array<{
    itemId: string
    scaleAssessmentId: string
    definitionHash: string
    presentationMode: 'ONE_BY_ONE' | 'ALL_AT_ONCE'
    trainingTiming?: TrainingTimingSnapshot
  }>
}

type StaticQuestionnaireTemplate = {
  templateHash: string
  slotSetHash: string
  displayKey: string
  formSections: Array<any>
  validationFormSections?: Array<any>
  requiredFormSlots: string[]
  canonicalRequiredFormSlotsJson: string
  canonicalValidationFormSectionsJson: string | null
  unitTemplates: StaticQuestionnaireUnitTemplate[]
  validationPlanByKey: Map<string, { plan: unknown; hash: string }>
  templateDto: WholeQuestionnaireTemplateDto
}

const MAX_STATIC_QUESTIONNAIRE_TEMPLATES = 64
const MAX_STATIC_QUESTIONNAIRE_TEMPLATE_BYTES = 16 * 1024 * 1024
const staticQuestionnaireTemplateCache = new BoundedArtifactCache<StaticQuestionnaireTemplate>(
  MAX_STATIC_QUESTIONNAIRE_TEMPLATES,
  MAX_STATIC_QUESTIONNAIRE_TEMPLATE_BYTES,
)
const staticTemplateCacheKeyByHash = new Map<string, string>()

export const clearWholeQuestionnaireStaticCacheForTest = () => {
  staticQuestionnaireTemplateCache.clear()
  staticTemplateCacheKeyByHash.clear()
}

const serializeWholeManifestUnit = (
  tmpl: StaticQuestionnaireUnitTemplate,
  assessmentId: string,
  admissionHash: string,
  deadlineMs: number | null,
  schemaVersion: 1 | 2,
  trainingTiming?: TrainingTimingSnapshot,
): string => {
  if (deadlineMs !== null && !Number.isFinite(deadlineMs)) {
    throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '提交数据包含无效数字', 400)
  }
  const parts: string[] = [
    `"admissionHash":${JSON.stringify(admissionHash)}`,
    `"assessmentId":${JSON.stringify(assessmentId)}`,
    `"deadlineMs":${deadlineMs === null ? 'null' : JSON.stringify(deadlineMs)}`,
    `"definitionHash":${tmpl.definitionHashJson}`,
    `"itemId":${tmpl.itemIdJson}`,
    schemaVersion === 2 ? tmpl.canonicalRuleV2KeyValue : tmpl.canonicalRuleV1KeyValue,
  ]
  if (trainingTiming !== undefined) {
    parts.push(`"trainingTiming":${stableSubmissionJson(trainingTiming)}`)
  }
  return `{${parts.join(',')}}`
}

export const computeWholeValidationHashFromTemplate = (
  binding: WholeValidationManifest['binding'],
  schemaVersion: 1 | 2,
  template: Pick<StaticQuestionnaireTemplate, 'canonicalRequiredFormSlotsJson' | 'canonicalValidationFormSectionsJson'>,
  units: Array<{
    tmpl: StaticQuestionnaireUnitTemplate
    assessmentId: string
    admissionHash: string
    deadlineMs: number | null
    trainingTiming?: TrainingTimingSnapshot
  }>,
): string => {
  const hash = createHash('sha256')
  hash.update(`{"binding":${stableSubmissionJson(binding)}`)
  if (template.canonicalValidationFormSectionsJson !== null) {
    hash.update(`,"formSections":${template.canonicalValidationFormSectionsJson}`)
  }
  hash.update(`,"requiredFormSlots":${template.canonicalRequiredFormSlotsJson}`)
  hash.update(`,"schemaVersion":${schemaVersion},"units":[`)
  for (let i = 0; i < units.length; i++) {
    if (i > 0) hash.update(',')
    const u = units[i]
    hash.update(serializeWholeManifestUnit(u.tmpl, u.assessmentId, u.admissionHash, u.deadlineMs, schemaVersion, u.trainingTiming))
  }
  hash.update(']}')
  return hash.digest('hex')
}

const buildScaleDisplayKey = (
  scaleAssessments: Array<{ compositeItemId: string | null; scale: { id: string; name: string | null; instruction: string | null } }>,
): string =>
  scaleAssessments
    .map(row => [row.compositeItemId, row.scale.id, row.scale.name ?? '', row.scale.instruction ?? ''].join('\u0000'))
    .sort()
    .join('\u0001')

const getOrBuildStaticTemplate = (
  parent: Awaited<ReturnType<typeof loadParent>>['parent'],
  children: Awaited<ReturnType<typeof loadParent>>['children'],
  frozen: Awaited<ReturnType<typeof loadParent>>['frozen'],
): StaticQuestionnaireTemplate => {
  // The SlotSet hash binds the frozen runtime, but the template also carries
  // scaleName / scale.instruction from the live scale row, which the SlotSet
  // hash does not cover. Include them in the key so an in-place scale rename
  // or instruction edit invalidates the cached display template instead of
  // serving the previous wording.
  const displayKey = buildScaleDisplayKey(children.map(({ child }: any) => child))
  const templateCacheKey = `${parent.frozenActiveSlotSetHash!}\u0002${displayKey}`
  let template = staticQuestionnaireTemplateCache.get(templateCacheKey)
  if (template) return template

  const rawSections = [...(parent.compositeAssessment.formSections || [])]
  rawSections.sort((left: any, right: any) => (left.position ?? 0) - (right.position ?? 0))
  // Server-side boundary for the context exclusion (X-04A review): the DTO's
  // executionMode=STEPPED alone cannot constrain direct API callers, so whole
  // delivery refuses context-bearing composites exactly like the eligibility
  // contract does. Their frozen context hash feeds downstream admission and
  // dynamic item projection and must commit through the stepped flow.
  if (rawSections.some((sec: any) => compositeSectionHasContext(sec))) {
    throw failure('含人口学上下文区段的问卷暂不支持整份交卷')
  }
  const formSections = rawSections.map((sec: any) => {
    const runtimeDef = compositeFormSectionRuntimeDefinition(sec)
    const definitionHash = formSectionIdentityHash(runtimeDef)
    const items = [...(sec.items || [])]
      .sort((left: any, right: any) => (left.formSectionPosition ?? left.position) - (right.formSectionPosition ?? right.position))
      .map((item: any) => ({
        id: item.id,
        formType: item.formType,
        formLabel: item.formLabel,
        formPlaceholder: item.formPlaceholder ?? null,
        required: item.required !== false,
        formOptions: item.formOptions ?? null,
        ...(item.formDefinition != null ? { formDefinition: publicTrainingFormDefinition(item.formDefinition) } : {}),
        ...(item.formPolicy != null ? { formPolicy: item.formPolicy } : {}),
        contextKey: item.contextKey ?? null,
        position: item.position,
        formSectionPosition: item.formSectionPosition ?? null,
      }))
    return {
      id: sec.id,
      title: sec.title,
      description: sec.description ?? null,
      position: sec.position,
      contextSection: compositeSectionHasContext(sec),
      definitionHash,
      items,
    }
  })
  const requiredFormSlots = frozen.slots.filter(slot => slot.required && slot.unitType === 'FORM_SECTION').map(slot => slot.slotKey)
  const unitTemplates: StaticQuestionnaireUnitTemplate[] = []
  for (const { child, runtime } of children) {
    const sets = new Map(runtime.definition.responseSets.map(set => [set.key, set.options.map(option => option.value)]))
    const ruleItems = runtime.definition.items.map(item => ({ itemCode: item.itemCode, required: Boolean(item.required), values: sets.get(item.responseSetKey)! }))
    const compiled = compileWholeRules(runtime.legacyDefinitionHash, ruleItems)
    const rule = compiled && wholeRules.has(compiled.hash) ? { rulesHash: compiled.hash } : { items: ruleItems }
    const presentationMode = runtime.measurementPresentation?.presentationMode ?? 'ONE_BY_ONE'
    const instruction = runtime.instruction !== undefined ? runtime.instruction?.text ?? null : child.scale.instruction
    const builtRunnerDef = runnerDefinition(runtime.definition)
    const canonicalRuleV1KeyValue = `"items":${stableSubmissionJson(ruleItems)}`
    const canonicalRuleV2KeyValue = 'rulesHash' in rule
      ? `"rulesHash":${JSON.stringify(rule.rulesHash)}`
      : canonicalRuleV1KeyValue
    unitTemplates.push({
      itemId: child.compositeItemId!,
      itemIdJson: JSON.stringify(child.compositeItemId!),
      scaleId: child.scale.id,
      scaleName: child.scale.name,
      instrumentVersion: child.scale.instrumentVersion,
      instruction,
      definitionHash: runtime.legacyDefinitionHash,
      definitionHashJson: JSON.stringify(runtime.legacyDefinitionHash),
      presentationMode,
      runnerDefinition: builtRunnerDef,
      staticDeliveryUnit: {
        itemId: child.compositeItemId!,
        definitionHash: runtime.legacyDefinitionHash,
        presentationMode,
        scale: {
          id: child.scale.id,
          name: child.scale.name,
          instruction,
          instrumentVersion: child.scale.instrumentVersion,
          definition: builtRunnerDef,
        },
      },
      rule,
      ruleItems,
      canonicalRuleV1KeyValue,
      canonicalRuleV2KeyValue,
    })
  }
  const positions = new Map(parent.compositeAssessment.items.map(item => [item.id, item.position]))
  unitTemplates.sort((left, right) => (positions.get(left.itemId) ?? 0) - (positions.get(right.itemId) ?? 0))
  const validationFormSections = formSections.length > 0 ? formSections.map(sec => ({
    sectionId: sec.id,
    definitionHash: sec.definitionHash,
    items: sec.items.map(item => ({
      id: item.id,
      required: item.required !== false,
      formType: item.formType,
    })),
  })) : undefined
  const templateCore = {
    slotSetHash: parent.frozenActiveSlotSetHash!,
    formSections,
    units: unitTemplates.map(tmpl => tmpl.staticDeliveryUnit),
  }
  const serializedCore = stableSubmissionJson(templateCore)
  const templateHash = createHash('sha256').update(serializedCore).digest('hex')
  template = {
    templateHash,
    slotSetHash: parent.frozenActiveSlotSetHash!,
    displayKey,
    formSections,
    requiredFormSlots,
    canonicalRequiredFormSlotsJson: stableSubmissionJson(requiredFormSlots),
    canonicalValidationFormSectionsJson: validationFormSections ? stableSubmissionJson(validationFormSections) : null,
    unitTemplates,
    validationFormSections,
    validationPlanByKey: new Map(),
    templateDto: {
      templateHash,
      slotSetHash: parent.frozenActiveSlotSetHash!,
      formSections,
      units: templateCore.units,
    },
  }
  const charge = Buffer.byteLength(serializedCore, 'utf8') * 3 + 4096
  staticQuestionnaireTemplateCache.set(templateCacheKey, template, charge)
  if (staticQuestionnaireTemplateCache.get(templateCacheKey)) {
    if (staticTemplateCacheKeyByHash.size >= MAX_STATIC_QUESTIONNAIRE_TEMPLATES * 4) {
      const oldest = staticTemplateCacheKeyByHash.keys().next().value
      if (oldest) staticTemplateCacheKeyByHash.delete(oldest)
    }
    staticTemplateCacheKeyByHash.set(templateHash, templateCacheKey)
  }
  return template
}

const ANONYMOUS_DELIVERY_VALIDATION_CONCURRENCY = 2

/**
 * Bound in-flight promises per request without extra runtime dependencies.
 * JavaScript single-threaded turns make incrementing nextIndex before await atomic.
 */
const runWithConcurrencyLimit = async <T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> => {
  if (items.length === 0) return
  const workerCount = Math.max(1, Math.min(limit, items.length))
  let nextIndex = 0
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const current = items[nextIndex++]!
      await worker(current)
    }
  }))
}

const deliverWholeQuestionnaire = async (
  attemptId: string,
  principal: Principal,
  options?: { preloaded?: Parameters<typeof loadParent>[2]; knownTemplateHashes?: ReadonlySet<string> },
): Promise<
  | { mode: 'definition'; definition: WholeQuestionnaireTemplateDto & { attemptId: string; attemptEpoch: number; contextSnapshotHash: string | null; units: any[] } }
  | { mode: 'binding'; binding: WholeQuestionnaireBindingDto }
> => {
  if (!assessmentReportConfig().wholeSubmitEnabled) throw failure('整份交卷入口暂未开启')
  const { parent, children, frozen } = await loadParent(attemptId, principal, options?.preloaded)
  if (parent.status !== 'IN_PROGRESS') throw failure('问卷已结束')

  const template = getOrBuildStaticTemplate(parent, children, frozen)
  const schemaVersion: 1 | 2 = process.env.ASSESSMENT_WHOLE_COMPACT_MANIFEST_ENABLED === 'true' ? 2 : 1
  const binding: WholeValidationManifest['binding'] = {
    attemptId: parent.id,
    attemptEpoch: parent.attemptEpoch,
    slotSetHash: parent.frozenActiveSlotSetHash!,
    contextHash: parent.contextSnapshotHash,
    userId: parent.userId,
    recoveryTokenHash: parent.recoveryTokenHash,
  }

  const admissions = await batchEnsureScaleAdmissionsAtDelivery(parent, children)
  const childByItemId = new Map(children.map(c => [c.child.compositeItemId!, c]))
  const verifiedEntries = template.unitTemplates.map((tmpl) => {
    const entry = childByItemId.get(tmpl.itemId)
    if (!entry) throw failure('量表冻结记录不完整')
    const { child, runtime } = entry
    if (child.status !== 'IN_PROGRESS') throw failure('已分量表交卷，不能改为整份交卷')
    const admission = admissions.get(child.id)
    if (!admission) throw failure('量表准入初始化失败')
    return { tmpl, child, runtime, admission }
  })

  const validateEntry = ({ child, runtime, admission }: (typeof verifiedEntries)[number]) =>
    assertUnifiedScaleDelivery({
      assessmentId: child.id,
      compositeAttemptId: attemptId,
      submissionId: 'whole-delivery-validation',
      attemptEpoch: parent.attemptEpoch,
      definitionHash: runtime.legacyDefinitionHash,
      contextSnapshotHash: parent.contextSnapshotHash,
      answers: [],
      ...principal,
    }, child, admission, runtime)

  if (principal.userId) {
    await Promise.all(verifiedEntries.map(validateEntry))
  } else {
    // Share only the in-request binding read; every unit still validates its
    // own frozen identity, and a fresh binding is checked before delivery.
    await withStudyPrincipalReadBatch(prisma, () =>
      runWithConcurrencyLimit(verifiedEntries, ANONYMOUS_DELIVERY_VALIDATION_CONCURRENCY, validateEntry))
  }

  const resolvedUnits = verifiedEntries.map(({ tmpl, child, admission }) => ({
    tmpl,
    child,
    assessmentId: child.id,
    admission,
    admissionHash: admission.snapshotHash,
    trainingTiming: admission.trainingTiming,
    deadlineMs: admission.schemaVersion === 2 && admission.scalePolicy?.deployment?.completionDeadline
      ? Date.parse(admission.scalePolicy.deployment.completionDeadline) : null,
  }))

  const allDeadlinesNull = resolvedUnits.every(u => u.deadlineMs === null)
  const planCacheKey = allDeadlinesNull
    ? `${schemaVersion}:null`
    : `${schemaVersion}:${resolvedUnits.map(u => String(u.deadlineMs)).join(',')}`
  let precomputedPlan = template.validationPlanByKey.get(planCacheKey)
  if (!precomputedPlan) {
    const plan: any = {
      schemaVersion,
      requiredFormSlots: template.requiredFormSlots,
      units: resolvedUnits.map(u => ({
        itemId: u.tmpl.itemId,
        definitionHash: u.tmpl.definitionHash,
        deadlineMs: u.deadlineMs,
        ...(schemaVersion === 2 ? u.tmpl.rule : { items: u.tmpl.ruleItems }),
      })),
    }
    if (template.validationFormSections && template.validationFormSections.length > 0) {
      plan.formSections = template.validationFormSections
    }
    precomputedPlan = {
      plan,
      hash: publicTemplateHash('WHOLE_VALIDATION_PLAN', plan),
    }
    if (template.validationPlanByKey.size >= 8) {
      const oldest = template.validationPlanByKey.keys().next().value
      if (oldest) template.validationPlanByKey.delete(oldest)
    }
    template.validationPlanByKey.set(planCacheKey, precomputedPlan)
  }

  const manifest: WholeValidationManifest = {
    schemaVersion,
    binding,
    requiredFormSlots: template.requiredFormSlots,
    units: resolvedUnits.map(u => ({
      itemId: u.tmpl.itemId,
      assessmentId: u.assessmentId,
      definitionHash: u.tmpl.definitionHash,
      ...(u.trainingTiming ? { trainingTiming: u.trainingTiming } : {}),
      admissionHash: u.admissionHash,
      deadlineMs: u.deadlineMs,
      ...(schemaVersion === 2 ? u.tmpl.rule : { items: u.tmpl.ruleItems }),
    })),
    ...(template.validationFormSections ? { formSections: template.validationFormSections } : {}),
  }

  const validationHash = computeWholeValidationHashFromTemplate(binding, schemaVersion, template, resolvedUnits)
  const encryptedValidation = await storeSharedWholeValidation(manifest, precomputedPlan)
  rememberVerifiedWholeValidationHash(encryptedValidation, validationHash)
  await storeWholeQuestionnaireValidation(
    parent,
    encryptedValidation,
    validationHash,
  )

  if (options?.knownTemplateHashes?.has(template.templateHash)) {
    return {
      mode: 'binding',
      binding: {
        attemptId,
        attemptEpoch: parent.attemptEpoch,
        slotSetHash: parent.frozenActiveSlotSetHash!,
        contextSnapshotHash: parent.contextSnapshotHash,
        templateHash: template.templateHash,
        units: resolvedUnits.map(({ tmpl, child, admission }) => ({
          itemId: tmpl.itemId,
          scaleAssessmentId: child.id,
          definitionHash: tmpl.definitionHash,
          presentationMode: tmpl.presentationMode,
          ...(admission.trainingTiming ? { trainingTiming: admission.trainingTiming } : {}),
        })),
      },
    }
  }

  return {
    mode: 'definition',
    definition: {
      attemptId,
      attemptEpoch: parent.attemptEpoch,
      slotSetHash: parent.frozenActiveSlotSetHash!,
      contextSnapshotHash: parent.contextSnapshotHash,
      templateHash: template.templateHash,
      units: resolvedUnits.map(({ tmpl, child, admission }) => ({
        ...tmpl.staticDeliveryUnit,
        scaleAssessmentId: child.id,
        ...(admission.trainingTiming ? { trainingTiming: admission.trainingTiming } : {}),
      })),
      formSections: template.formSections,
    },
  }
}

/** Delivery only: freeze each admission once, before collecting any answers. */
export const getWholeQuestionnaireDefinition = async (attemptId: string, principal: Principal, preloaded?: Parameters<typeof loadParent>[2]) => withSharedControlContext(async () => {
  const result = await deliverWholeQuestionnaire(attemptId, principal, { preloaded })
  if (result.mode !== 'definition') throw failure('问卷定义生成失败')
  return result.definition
})

export const getWholeQuestionnaireDelivery = async (
  attemptId: string,
  principal: Principal,
  options?: { preloaded?: Parameters<typeof loadParent>[2]; knownTemplateHashes?: ReadonlySet<string> },
) => withSharedControlContext(() => deliverWholeQuestionnaire(attemptId, principal, options))

export const getWholeQuestionnaireTemplate = async (
  attemptId: string,
  templateHash: string,
  principal: Principal,
): Promise<WholeQuestionnaireTemplateDto> => withSharedControlContext(async () => {
  if (!assessmentReportConfig().wholeSubmitEnabled) throw failure('整份交卷入口暂未开启')
  if (!/^[a-f0-9]{64}$/.test(templateHash)) {
    throw new InstrumentFinalSubmitError('DEFINITION_MISMATCH', '问卷模板哈希格式无效', 400)
  }

  const cachedKey = staticTemplateCacheKeyByHash.get(templateHash)
  const cached = cachedKey ? staticQuestionnaireTemplateCache.get(cachedKey) : undefined
  if (cached && cached.templateHash === templateHash) {
    const attemptRow = await prisma.compositeAssessmentAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        userId: true,
        recoveryTokenHash: true,
        status: true,
        attemptEpoch: true,
        asyncReportEpoch: true,
        assignmentRef: true,
        deliveryMode: true,
        runtimeGeneration: true,
        frozenActiveSlotSetHash: true,
        trainingFlowSnapshotHash: true,
        compositeAssessment: {
          select: {
            productKind: true,
            reportPackageKey: true,
            analysisProtocolKey: true,
            trainingFlowFrozen: true,
            trainingVariantFrozen: true,
            trainingVariantDigest: true,
          },
        },
        scaleAssessments: {
          select: {
            compositeItemId: true,
            scale: { select: { id: true, name: true, instruction: true } },
          },
        },
      },
    })
    if (!attemptRow) throw failure('问卷作答不存在', 404)
    const owned = principal.userId ? attemptRow.userId === principal.userId
      : attemptRow.userId === null && Boolean(principal.recoveryTokenHash && attemptRow.recoveryTokenHash === principal.recoveryTokenHash)
    const wholeEligible = attemptRow.asyncReportEpoch === attemptRow.attemptEpoch
      || acceptsAsyncCompositeReport(attemptRow)
      || acceptsBundleWholeAdmission(attemptRow)
      || acceptsEducationWholeMaterialization(attemptRow)
    if (
      owned
      && attemptRow.deliveryMode === 'FINAL_ONLY'
      && attemptRow.runtimeGeneration === 'UNIFIED_V1'
      && attemptRow.trainingFlowSnapshotHash == null
      && attemptRow.compositeAssessment.trainingFlowFrozen == null
      && attemptRow.compositeAssessment.trainingVariantFrozen == null
      && attemptRow.compositeAssessment.trainingVariantDigest == null
      && wholeEligible
    ) {
      if (attemptRow.status !== 'IN_PROGRESS') throw failure('问卷已结束')
      if (
        attemptRow.frozenActiveSlotSetHash === cached.slotSetHash
        && buildScaleDisplayKey(attemptRow.scaleAssessments) === cached.displayKey
      ) {
        return cached.templateDto
      }
    }
  }

  const { parent, children, frozen } = await loadParent(attemptId, principal)
  if (parent.status !== 'IN_PROGRESS') throw failure('问卷已结束')
  const template = getOrBuildStaticTemplate(parent, children, frozen)
  if (template.templateHash !== templateHash) {
    throw new InstrumentFinalSubmitError('DEFINITION_MISMATCH', '问卷模板版本已更新，请重新获取', 409)
  }
  return template.templateDto
})

// Preserve the canonical order used by stableSubmissionJson. A consecutive
// client list already in that order can be serialized without copying it.
const sortedBy = <T>(rows: T[], key: (row: T) => string): T[] => {
  for (let i = 1; i < rows.length; i++) {
    if (key(rows[i - 1]).localeCompare(key(rows[i])) > 0) return [...rows].sort((left, right) => key(left).localeCompare(key(right)))
  }
  return rows
}
const logicalPayload = (attemptId: string, input: WholeQuestionnaireSubmitInput, timingSnapshotHash?:string) => ({
  ...(timingSnapshotHash ? {trainingTimingSnapshotHash:timingSnapshotHash} : {}),
  attemptId, attemptEpoch: input.attemptEpoch, slotSetHash: input.slotSetHash, contextSnapshotHash: input.contextSnapshotHash,
  units: sortedBy(input.units, unit => unit.itemId).map(unit => {
    const answers = sortedBy(unit.answers, answer => answer.itemCode)
    return answers === unit.answers ? unit : { ...unit, answers }
  }),
  ...(input.formAnswers && input.formAnswers.length > 0 ? {
    formAnswers: [...input.formAnswers].sort((a, b) => a.sectionId.localeCompare(b.sectionId)).map(section => ({
      ...section,
      answers: [...section.answers].sort((a, b) => a.formItemId.localeCompare(b.formItemId)),
    }))
  } : {}),
})
const ordinaryWholePayloadKeys = [
  'attemptId', 'attemptEpoch', 'slotSetHash', 'contextSnapshotHash', 'units',
  'itemId', 'definitionHash', 'answers', 'itemCode', 'responseValue', 'responseTimeMs', 'changeCount',
].sort((left, right) => left.localeCompare(right))

export const prepareWholeSubmissionPayload = (attemptId: string, input: WholeQuestionnaireSubmitInput,
  timingSnapshotHash?: string, anonymous = false) => {
  const logical = logicalPayload(attemptId, input, timingSnapshotHash)
  if (anonymous && !timingSnapshotHash && !input.formAnswers?.length
    && input.units.every(unit => unit.itemTimings === undefined && unit.deviceInputProvenance === undefined)) {
    // The strict Whole/Scale schemas allow only these fields in ordinary Scale
    // units. Serialize the same ordered properties without rebuilding every
    // answer as a new object. Historical stored envelopes use the general path.
    const json = JSON.stringify(logical, ordinaryWholePayloadKeys)
    return { bytes: Buffer.byteLength(json, 'utf8'), hash: createHash('sha256').update(json, 'utf8').digest('hex') }
  }
  const { bytes, hash } = prepareCanonicalSubmission(logical)
  return { bytes, hash }
}
const childSubmissionId = (submissionId: string, itemId: string) => 'whole-' + createHash('sha256').update(submissionId + '/' + itemId).digest('hex')
const receiptResponse = (attemptId: string, submissionId: string, payloadHash: string, acceptedAt: Date,
  replayed: boolean, receiptOnly: boolean, feedbackPollProfile: ReportFeedbackProfile = 'QUEUED') => ({
  attemptId, submissionId, payloadHash, acceptedAt, committedAt: new Date(), replayed,
  status: 'ACCEPTED' as const, hasAcceptedSubmission: true,
  ...(receiptOnly ? { receiptOnly: true as const } : {
    feedbackPollProfile,
    reportStatus: { state: 'PENDING', retryAfterSeconds: feedbackPollProfile === 'FAST_START' ? 0.25 : 2 },
  }),
})

type WholeSubmissionHeader = Prisma.CompositeAssessmentAttemptGetPayload<{
  select: typeof REPORT_PARENT_SELECT & { userId: true; recoveryTokenHash: true };
}> & { consentId: string | null;trainingTimingSnapshot:unknown;
  trainingVariantAllocationEncrypted: string | null; trainingVariantAllocationHash: string | null;
  compositeAssessment: { trainingVariantDraft: unknown; trainingVariantFrozen: unknown; trainingVariantDigest: string | null } }
/** One fresh read of ownership, product eligibility and the current receipt. */
const loadWholeSubmissionContext = async (attemptId: string, boundAssignmentRef?: string,
  ordinary?: { product: OrdinarySelfWholeProduct; userId: string }) => {
  const authority = ordinary && ordinarySelfWholeAccessQuery(ordinary.product, ordinary.userId, { attemptId })
  if (ordinary && !authority) return null
  const binding = !authority && boundAssignmentRef ? Prisma.sql`${boundAssignmentRef}` : undefined
  const rows = await prisma.$queryRaw<Array<Omit<WholeSubmissionHeader, 'compositeAssessment'> & {
    productKind: WholeSubmissionHeader['compositeAssessment']['productKind'];
    reportPackageKey: string | null; analysisProtocolKey: string | null;
    trainingFlowDraft: Prisma.JsonValue;trainingFlowFrozen:Prisma.JsonValue;trainingFlowDigest:string|null;
    trainingVariantDraft: unknown; trainingVariantFrozen: unknown; trainingVariantDigest: string | null;
    currentAssignment?: RuntimeConsentAssignment | null;
    ordinaryId?: string | null; ordinaryOpened?: boolean; ordinaryAllowed?: boolean; ordinaryStopped?: boolean;
    jobId: string | null; jobStatus: string | null; leaseToken: string | null;
    wholeSubmissionId: string | null; wholePayloadHash: string | null; wholeAcceptedAt: Date | null;
    wholeValidationEncrypted: string | null; wholeValidationHash: string | null;
  }>>`
    SELECT parent."id" AS "id",
      parent."status" AS "status",
      parent."progress" AS "progress",
      parent."completed_at" AS "completedAt",
      parent."attempt_epoch" AS "attemptEpoch",
      parent."async_report_epoch" AS "asyncReportEpoch",
      parent."delivery_mode" AS "deliveryMode",
      parent."runtime_generation" AS "runtimeGeneration",
      parent."frozen_active_slot_set_hash" AS "frozenActiveSlotSetHash",
      parent."context_snapshot_hash" AS "contextSnapshotHash",
      parent."aggregate_input_hash" AS "aggregateInputHash",
      parent."assignment_ref" AS "assignmentRef", parent."consent_id" AS "consentId",
      ${authority ? Prisma.sql`ordinary.id AS "ordinaryId", ordinary.opened AS "ordinaryOpened",
        ordinary.allowed AS "ordinaryAllowed", ordinary.stopped AS "ordinaryStopped",
        ordinary."currentAssignment" AS "currentAssignment",` : Prisma.empty}
      ${binding ? Prisma.sql`CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
        'assignmentId', a.id, 'status', a.status, 'consentId', a.consent_id,
        'subjectUserId', a.subject_user_id, 'respondentUserId', a.respondent_user_id, 'respondentRole', a.respondent_role,
        'createdByUserId', a.created_by_user_id, 'relationshipKind', a.relationship_kind, 'visibilityPolicyKey', a.visibility_policy_key,
        'policyDomain', a.policy_domain, 'resourceKind', a.resource_kind, 'resourceKey', a.resource_key, 'resourceVersion', a.resource_version
      ) END AS "currentAssignment",` : Prisma.empty}
      parent."delivery_course_id" AS "deliveryCourseId",
      parent."training_timing_snapshot" AS "trainingTimingSnapshot",
      parent."training_flow_snapshot_encrypted" AS "trainingFlowSnapshotEncrypted", parent."training_flow_snapshot_hash" AS "trainingFlowSnapshotHash",
      parent."training_flow_path_encrypted" AS "trainingFlowPathEncrypted", parent."training_flow_path_hash" AS "trainingFlowPathHash",
      parent."training_variant_allocation_encrypted" AS "trainingVariantAllocationEncrypted",
      parent."training_variant_allocation_hash" AS "trainingVariantAllocationHash",
      parent."user_id" AS "userId", parent."receipt_only" AS "receiptOnly",
      parent."recovery_token_hash" AS "recoveryTokenHash",
      product."product_kind" AS "productKind", product."report_package_key" AS "reportPackageKey",
      product."analysis_protocol_key" AS "analysisProtocolKey",
      product."training_variant_draft" AS "trainingVariantDraft",
      product."training_variant_frozen" AS "trainingVariantFrozen",
      product."training_variant_digest" AS "trainingVariantDigest",
      product."training_flow_draft" AS "trainingFlowDraft", product."training_flow_frozen" AS "trainingFlowFrozen", product."training_flow_digest" AS "trainingFlowDigest",
      job."id" AS "jobId", job."status" AS "jobStatus", job."lease_token" AS "leaseToken",
      job."whole_submission_id" AS "wholeSubmissionId", job."whole_payload_hash" AS "wholePayloadHash",
      job."whole_accepted_at" AS "wholeAcceptedAt",
      CASE WHEN job."whole_submission_id" IS NULL THEN job."whole_validation_encrypted" END AS "wholeValidationEncrypted",
      CASE WHEN job."whole_submission_id" IS NULL THEN job."whole_validation_hash" END AS "wholeValidationHash"
    FROM "composite_assessment_attempts" AS parent
    JOIN "composite_assessments" AS product ON product."id" = parent."composite_assessment_id"
    LEFT JOIN "composite_report_jobs" AS job ON job."attempt_id" = parent."id" AND job."attempt_epoch" = parent."attempt_epoch"
    ${authority ? Prisma.sql`LEFT JOIN (${authority}) ordinary ON ordinary.id=parent.id` : Prisma.empty}
    ${binding ? Prisma.sql`LEFT JOIN relational_assessment_assignments a
      ON a.id=parent.assignment_ref AND a.id=${binding} AND a.policy_domain='ORGANIZATION_RUN'` : Prisma.empty}
    WHERE parent."id" = ${attemptId}
  `
  const row = rows[0]
  if (!row) return null
  if (ordinary && !assertOrdinarySelfWholeBound({
    id: row.ordinaryId ?? null, opened: row.ordinaryOpened === true,
    allowed: row.ordinaryAllowed === true, stopped: row.ordinaryStopped === true,
  })) return null
  const parent: WholeSubmissionHeader = { ...row, compositeAssessment: {
    productKind: row.productKind, reportPackageKey: row.reportPackageKey, analysisProtocolKey: row.analysisProtocolKey,
    trainingFlowDraft:row.trainingFlowDraft,trainingFlowFrozen:row.trainingFlowFrozen,trainingFlowDigest:row.trainingFlowDigest,
    trainingVariantDraft: row.trainingVariantDraft, trainingVariantFrozen: row.trainingVariantFrozen, trainingVariantDigest: row.trainingVariantDigest,
  } }
  const prior: WholeQuestionnaireReceipt | null = row.jobId ? {
    id: row.jobId, status: row.jobStatus!, leaseToken: row.leaseToken, wholeSubmissionId: row.wholeSubmissionId,
    wholePayloadHash: row.wholePayloadHash, wholeAnswersEncrypted: null, wholeAcceptedAt: row.wholeAcceptedAt,
    wholeValidationEncrypted: row.wholeValidationEncrypted, wholeValidationHash: row.wholeValidationHash,
  } : null
  return { parent, prior, currentAssignment: row.currentAssignment }
}

export function submitWholeQuestionnaire(attemptId: string, input: WholeQuestionnaireSubmitInput, principal: Principal,
  receivedAtMs?: number, boundAssignmentRef?: string): Promise<ReturnType<typeof receiptResponse>>
export function submitWholeQuestionnaire(attemptId: string, input: () => WholeQuestionnaireSubmitInput, principal: { userId: string },
  receivedAtMs: number, boundAssignmentRef: undefined, ordinaryProduct: OrdinarySelfWholeProduct): Promise<ReturnType<typeof receiptResponse> | null>
/** One HTTP body, one durable encrypted answer envelope, one transactional job. */
export async function submitWholeQuestionnaire(attemptId: string, submission: WholeQuestionnaireSubmitInput | (() => WholeQuestionnaireSubmitInput), principal: Principal,
  receivedAtMs = Date.now(), boundAssignmentRef?: string, ordinaryProduct?: OrdinarySelfWholeProduct) {
  const admissionStarted = process.hrtime.bigint()
  const anonymous = !principal.userId && Boolean(principal.recoveryTokenHash)
  return withWholeSubmitAdmission(async () => {
  assessmentTimelineSpan('whole.admission_wait', admissionStarted)
  const ordinary = ordinaryProduct && principal.userId ? { product: ordinaryProduct, userId: principal.userId } : undefined
  const context = await traceAssessmentPhase('whole.owner_header_query', () => loadWholeSubmissionContext(attemptId, boundAssignmentRef, ordinary))
  if (!context) {
    if (ordinary) return null
    throw failure('问卷作答不存在', 404)
  }
  const { parent, prior, currentAssignment } = context
  const owned = principal.userId ? parent.userId === principal.userId
    : parent.userId === null && Boolean(principal.recoveryTokenHash && parent.recoveryTokenHash === principal.recoveryTokenHash)
  if (!owned || (boundAssignmentRef && parent.assignmentRef !== boundAssignmentRef)) throw failure('无权限操作此问卷', 403)
  const input = typeof submission === 'function' ? submission() : submission
  const runWithPressure = typeof wholeSubmissionPriority.trackVerifiedWholeSubmissionPressure === 'function'
    ? wholeSubmissionPriority.trackVerifiedWholeSubmissionPressure
    : async <T>(op: () => Promise<T>, _anonymous: boolean): Promise<T> => op()
  return runWithPressure(async () => {
  // Education routes do not repeat this check in middleware. Training keeps the
  // reuse switch because its router already runs the consent guard.
  if (principal.userId && (isEducationWholeAttempt(parent) || process.env.ASSESSMENT_WHOLE_REQUEST_CONTEXT_REUSE_ENABLED !== 'false')) {
    const { relationalRuntimeConsentAuthority } = await import('../assessment-relational/runtime-consent')
    await relationalRuntimeConsentAuthority.assertCompositeFinal(attemptId, principal.userId, parent, currentAssignment)
  }
  if (input.attemptEpoch !== parent.attemptEpoch || input.slotSetHash !== parent.frozenActiveSlotSetHash) throw failure('交卷版本与当前问卷不匹配')
  // A cached validation manifest is scientific data, never allocation authority.
  // Check all partial markers before receipt replay or registration; ordinary
  // questionnaires retain their single-header fast path. Variant authorization
  // re-verifies even a replayed receipt: a frozen allocation that disappeared
  // after acceptance must never ACK again.
  const verifiedParent = hasTrainingVariantMetadata(parent)
    ? await traceAssessmentPhase('whole.variant_scope', () => loadParent(attemptId, principal)) : undefined
  if (verifiedParent) {
    if (!hasTrainingVariantMetadata(verifiedParent.parent)) throw failure('概率分卷冻结来源已改变')
    assertReportJobIdentity(verifiedParent.parent, { attemptEpoch: parent.attemptEpoch,
      slotSetHash: parent.frozenActiveSlotSetHash!, contextHash: parent.contextSnapshotHash })
  }
  const timingSnapshot=readTrainingTimingSnapshot(parent.trainingTimingSnapshot)
  if(timingSnapshot&&timingSnapshot.attemptEpoch!==parent.attemptEpoch)throw failure('计时冻结版本不匹配')
  const timingSnapshotHash=timingSnapshot?.snapshotHash
  const canonical = traceAssessmentPhaseSync('whole.payload_hash', () => prepareWholeSubmissionPayload(attemptId, input, timingSnapshotHash,
    parent.userId === null && ['QUESTIONNAIRE', 'ASSESSMENT_BUNDLE'].includes(parent.compositeAssessment.productKind)))
  assertCanonicalSubmissionPayloadSize(canonical, 1536 * 1024, '整份问卷')
  if (prior?.wholeSubmissionId) {
    // X-04A: the accepted receipt replays before the context comparison, because
    // worker-side Form materialization may advance the parent context hash
    // (context sections commit at worker time) and a lost-ACK retry must still
    // replay. Epoch, slot-set and variant authorization above still bind every
    // replay; same id + different payload hash conflicts.
    if (prior.wholeSubmissionId !== input.submissionId || prior.wholePayloadHash !== canonical.hash) throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '已收到不同的整份交卷内容', 409)
    return receiptResponse(attemptId, input.submissionId, canonical.hash, prior.wholeAcceptedAt!, true, parent.receiptOnly, readWholeReportFeedbackHint(attemptId, input.submissionId).profile)
  }
  // The context hash is the only receipt-binding component whole Form
  // materialization can advance; compare it for fresh submissions only.
  if (input.contextSnapshotHash !== parent.contextSnapshotHash) throw failure('交卷版本与当前问卷不匹配')
  const settings = assessmentReportConfig()
  if (!settings.wholeSubmitEnabled || (!settings.enabled && parent.asyncReportEpoch !== parent.attemptEpoch)) {
    throw new InstrumentFinalSubmitError('INSTRUMENT_NOT_AVAILABLE', '整卷接收暂时暂停，本机封存答案已保留；稍后可用原交卷标识继续确认。', 503)
  }
  if (parent.asyncReportEpoch !== parent.attemptEpoch && !acceptsAsyncCompositeReport(parent)
    && !acceptsBundleWholeAdmission(parent) && !acceptsEducationWholeMaterialization(parent)) throw failure('此问卷尚未启用整份交卷')
  if (parent.status !== 'IN_PROGRESS' || !prior?.wholeValidationEncrypted || !prior.wholeValidationHash) throw failure('问卷尚未完整交付或已结束')
  await traceAssessmentPhase('whole.storage_admission', admitWholeReceiptStorage)
  const manifest = await traceAssessmentPhase('whole.manifest_decrypt', () => loadSharedWholeValidation<WholeValidationManifest>(prior.wholeValidationEncrypted!))
  const cachedManifestHash = readVerifiedWholeValidationHash(prior.wholeValidationEncrypted!)
  const manifestHash = cachedManifestHash ?? prepareCanonicalSubmission(manifest).hash
  if ((manifest.schemaVersion !== 1 && manifest.schemaVersion !== 2) || manifestHash !== prior.wholeValidationHash
    || manifest.binding.attemptId !== parent.id || manifest.binding.attemptEpoch !== parent.attemptEpoch
    || manifest.binding.slotSetHash !== parent.frozenActiveSlotSetHash || manifest.binding.contextHash !== parent.contextSnapshotHash
    || manifest.binding.userId !== parent.userId || manifest.binding.recoveryTokenHash !== parent.recoveryTokenHash) throw failure('问卷交付校验与当前作答绑定不匹配')
  if (!cachedManifestHash) rememberVerifiedWholeValidationHash(prior.wholeValidationEncrypted!, manifestHash)
  if(manifest.units.some(unit=>unit.trainingTiming?.snapshotHash!==timingSnapshotHash))throw failure('计时策略与整卷准入不匹配')
  const rules = await traceAssessmentPhase('whole.validation_rules_resolve', () => ensureWholeRules(attemptId, principal, manifest, verifiedParent))
  const prepared = traceAssessmentPhaseSync('whole.integrity_check', () => prepareFromWholeManifest(input, manifest, rules, principal, receivedAtMs))
  const coveredFormSlots = new Set(prepared.formAnswers.map(f => formSectionSlotKey(f.sectionId)))
  const remainingRequiredFormSlots = manifest.requiredFormSlots.filter(key => !coveredFormSlots.has(key))
  // An education Whole receipt must cover every frozen required Form section.
  // Training may have separately committed context Forms before its Whole receipt.
  if (isEducationWholeAttempt(parent) && remainingRequiredFormSlots.length > 0) {
    throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '整份问卷缺少必需表单区段', 409)
  }
  if (prepared.formAnswers.length > 0) {
    // X-04A: deterministic Form validation at receipt time, through the same
    // frozen-admission chain the worker will use — an answer class the worker
    // could not materialize must never be ACKed.
    await traceAssessmentPhase('whole.form_frozen_validation', () => verifyWholeFormSectionsAtReceipt(attemptId, prepared.formAnswers))
  }
  const encrypted = traceAssessmentPhaseSync('whole.envelope_encrypt', () => encryptWholeRawPayload({ schemaVersion: 1, binding: { attemptId, attemptEpoch: input.attemptEpoch,
    slotSetHash: input.slotSetHash, contextHash: input.contextSnapshotHash }, payloadHash: canonical.hash,
    ...(timingSnapshotHash?{timingSnapshotHash}:{}),respondentUserId: parent.userId, recoveryTokenHash: parent.recoveryTokenHash,
    units: prepared.units,
    ...(prepared.formAnswers.length > 0 ? { formAnswers: prepared.formAnswers } : {}) }))
  // Resolve every selected real child inside the same receipt SQL statement
  // (single-statement atomic receipt when detached/atomic mode is active;
  // identical fallback check inside the interactive transaction otherwise).
  // Business decision: attempts already started may finish after an emergency
  // stop, so no collection re-check runs here; new STARTs remain blocked.
  const receipt = await registerWholeQuestionnaireReceipt(parent, {
    submissionId: input.submissionId, payloadHash: canonical.hash, answersEncrypted: encrypted, acceptedAt: new Date(receivedAtMs),
    requiredFormSlots: remainingRequiredFormSlots, validationHash: prior.wholeValidationHash,
    rejectPriorUnitSnapshots: isEducationWholeAttempt(parent),
    expectedChildren: prepared.units.map(unit => ({ assessmentId: unit.assessmentId, itemId: unit.itemId })),
  })
  const queueDepth = detachedWholeReceiptsEnabled() && !receipt.replayed ? recordWholeReceiptStored() : receipt.queueDepth
  const feedback = parent.receiptOnly ? undefined : rememberWholeReportFeedbackHint(attemptId, input.submissionId, queueDepth)
  return receiptResponse(attemptId, input.submissionId, canonical.hash, receipt.acceptedAt, receipt.replayed, parent.receiptOnly, feedback?.profile)
  }, anonymous && ['QUESTIONNAIRE', 'ASSESSMENT_BUNDLE'].includes(parent.compositeAssessment.productKind))
  }, anonymous)
}

/** Completion poll for an education whole receipt. It does not project a report. */
export const readEducationWholeProgress = async (attemptId: string, userId: string, executionStatus?: string) => {
  const [progress] = await prisma.$queryRaw<EducationWholeProgressRow[]>`
    SELECT parent.attempt_epoch AS epoch, parent.status AS "parentStatus", parent.receipt_only AS "receiptOnly",
      COALESCE(job.whole_submission_id, final.submission_id) AS "wholeSubmissionId",
      job.status AS "jobStatus",
      (final.attempt_id IS NOT NULL) AS "v2FinalCommitted",
      exec.status AS "executionStatus"
    FROM composite_assessment_attempts parent
    JOIN composite_assessments publication ON publication.id=parent.composite_assessment_id
    LEFT JOIN composite_report_jobs job ON job.attempt_id=parent.id AND job.attempt_epoch=parent.attempt_epoch
    LEFT JOIN composite_attempt_finals final ON final.attempt_id=parent.id AND final.attempt_epoch=parent.attempt_epoch
    LEFT JOIN assessment_run_executions exec ON exec.runtime_binding_kind='COMPOSITE' AND exec.runtime_binding_ref=parent.id
    WHERE parent.id=${attemptId} AND parent.user_id=${userId} AND parent.assignment_ref<>''
      AND publication.product_kind='ORGANIZATION_RESOURCE'
  `
  if (!progress) throw failure('无权限操作此问卷', 403)
  return educationWholeProgressFromRow(attemptId, progress, executionStatus ?? progress.executionStatus ?? undefined)
}

type EducationWholeProgressRow = {
  epoch: number
  receiptOnly?: boolean
  parentStatus: WholeSubmissionHeader['status']
  wholeSubmissionId: string | null
  jobStatus: CompositeReportJob['status'] | null
  v2FinalCommitted?: boolean
  executionStatus?: string | null
}

export function educationWholeProgressFromRow(attemptId: string, progress: EducationWholeProgressRow, executionStatus?: string) {
  // The parent and assignment commit before the Run can release Teacher feedback.
  // Use the authorized execution snapshot even if the worker advances during this read.
  const awaitingRun = executionStatus === 'STARTED' && progress.parentStatus === 'COMPLETED' && Boolean(progress.wholeSubmissionId)
  const terminalFailure = progress.jobStatus === 'FAILED' || progress.jobStatus === 'CANCELLED' ? progress.jobStatus : undefined
  // Parent/Run completion is not the report job's durable READY commit.
  const jobState = progress.jobStatus ?? 'WAITING'
  // Receipt-only completion follows the committed parent/Run, not a report
  // materialization job. WHOLE_V2 commits single-row FINAL synchronously so
  // completed V2 attempts are immediately READY without a report_jobs row.
  const receiptCompleted = progress.receiptOnly === true && progress.parentStatus === 'COMPLETED' && executionStatus === 'COMPLETED'
  const v2Ready = progress.v2FinalCommitted === true && progress.parentStatus === 'COMPLETED' && !awaitingRun
  const reportState = receiptCompleted || v2Ready ? 'READY' : terminalFailure ?? (awaitingRun || (progress.parentStatus !== 'COMPLETED' && jobState === 'READY')
    ? 'PROCESSING' : jobState)
  const waitEnabled = !progress.receiptOnly && Boolean(progress.wholeSubmissionId) && reportReadyWaitAvailable()
  return {
    ...(progress.receiptOnly ? { receiptOnly: true as const } : {}),
    ...(waitEnabled ? { feedbackWaitMs: REPORT_READY_MAX_WAIT_MS } : {}),
    attemptId, attemptEpoch: progress.epoch, status: awaitingRun ? 'IN_PROGRESS' : progress.parentStatus,
    wholeSubmissionReceived: Boolean(progress.wholeSubmissionId),
    ...(executionStatus === 'COMPLETED' && progress.parentStatus === 'COMPLETED' ? { runCompleted: true as const } : {}),
    reportStatus: { state: reportState },
  }
}

const isEducationProgressPending = (status: ReturnType<typeof educationWholeProgressFromRow>): boolean => (
  !status.receiptOnly
  && status.wholeSubmissionReceived
  && !['FAILED', 'CANCELLED'].includes(status.reportStatus.state)
  && (status.status !== 'COMPLETED' || status.reportStatus.state !== 'READY')
)

/** Optional Redis Pub/Sub long-poll alignment for School/Teacher /whole/progress.
 * Captures the notification sequence before the authoritative pre-wait read so
 * a worker READY commit between middleware and subscription can never be lost. */
export const readEducationWholeProgressWithWait = async (
  attemptId: string,
  userId: string,
  options: {
    bound?: EducationWholeProgressRow & { executionStatus?: string }
    executionStatus?: string
    waitMs?: number
    signal?: AbortSignal
  } = {},
) => {
  const waitMs = Number.isFinite(options.waitMs) && (options.waitMs ?? 0) > 0 ? options.waitMs! : 0
  if (waitMs <= 0) {
    return options.bound
      ? educationWholeProgressFromRow(attemptId, options.bound, options.bound.executionStatus)
      : readEducationWholeProgress(attemptId, userId, options.executionStatus)
  }
  if (options.bound) {
    const initial = educationWholeProgressFromRow(attemptId, options.bound, options.bound.executionStatus)
    if (!isEducationProgressPending(initial)) return initial
  }
  await prepareReportReadyNotifications()
  const sequence = reportReadyNotificationSequence()
  const current = await readEducationWholeProgress(attemptId, userId)
  if (!isEducationProgressPending(current)) return current
  const wait = beginReportReadyWait(attemptId, current.attemptEpoch, waitMs, options.signal, sequence)
  if (!wait) return { ...current, feedbackWaitMs: 0 }
  try {
    const result = await wait.done
    if (options.signal?.aborted) return current
    const refreshed = await readEducationWholeProgress(attemptId, userId)
    return result === 'unavailable' ? { ...refreshed, feedbackWaitMs: 0 } : refreshed
  } finally {
    wait.cancel()
  }
}

/** Consumes only the committed envelope; a crash replays the same child ids. */
export const processWholeQuestionnaireAnswers = async (job: CompositeReportJob,
  onVerifiedContext?: (context: WholeQuestionnaireReportContext) => void,
): Promise<boolean> => withSharedControlContext(async () => {
  const receipt = job
  if (!receipt.wholeSubmissionId) return false
  if (!job.leaseToken || receipt.status !== 'PROCESSING' || !receipt.wholeAnswersEncrypted || !receipt.wholeAcceptedAt) throw failure('整份交卷处理租约已改变')
  const execution: WholeReceiptExecution = { submissionId: receipt.wholeSubmissionId, payloadHash: receipt.wholePayloadHash!, leaseToken: job.leaseToken, acceptedAtMs: receipt.wholeAcceptedAt.getTime() }
  const envelope = unpackWholeRawEnvelope(decryptUnifiedRuntimePayload<{ schemaVersion: number; binding: { attemptId: string; attemptEpoch: number; slotSetHash: string; contextHash: string | null };
    timingSnapshotHash?:string; payloadHash: string; respondentUserId?: string | null; recoveryTokenHash?: string | null;
    units: Array<Parameters<typeof submitUnifiedScaleAssessmentFinal>[0] & { itemId: string }>;
    formAnswers?: Array<{ sectionId: string; definitionHash: string; answers: Array<{ formItemId: string; value: unknown; otherText?: string }> }>;
  }>(receipt.wholeAnswersEncrypted))
  if (envelope.schemaVersion !== 1 || envelope.binding.attemptId !== job.attemptId || envelope.binding.attemptEpoch !== job.attemptEpoch
    || envelope.binding.slotSetHash !== job.slotSetHash || envelope.binding.contextHash !== job.contextHash
    || envelope.payloadHash !== receipt.wholePayloadHash || prepareCanonicalSubmission(logicalPayload(job.attemptId, { submissionId: receipt.wholeSubmissionId,
      attemptEpoch: job.attemptEpoch, slotSetHash: job.slotSetHash, contextSnapshotHash: job.contextHash,
      units: envelope.units.map(unit => ({ itemId: unit.itemId, definitionHash: unit.definitionHash, answers: unit.answers,
        ...(unit.itemTimings!==undefined ? {itemTimings:unit.itemTimings} : {}),
        ...(unit.deviceInputProvenance ? { deviceInputProvenance: unit.deviceInputProvenance } : {}) })),
      ...(envelope.formAnswers && envelope.formAnswers.length > 0 ? {
        formAnswers: envelope.formAnswers.map(section => ({
          sectionId: section.sectionId,
          definitionHash: section.definitionHash,
          answers: section.answers.map(ans => ({
            formItemId: ans.formItemId,
            value: ans.value,
            ...(ans.otherText !== undefined ? { otherText: ans.otherText } : {}) })),
        })),
      } : {}),
    },envelope.timingSnapshotHash)).hash !== receipt.wholePayloadHash) throw failure('整份答案封存内容无法验证')
  execution.studyReceipt=await acceptedStudyReceipt(job,envelope)
  const principal = envelope.units[0]?.userId ? { userId: envelope.units[0].userId }
    : envelope.units[0]?.recoveryTokenHash ? { recoveryTokenHash: envelope.units[0].recoveryTokenHash }
    : envelope.respondentUserId ? { userId: envelope.respondentUserId }
    : { recoveryTokenHash: envelope.recoveryTokenHash ?? undefined }
  const reuseCommitted = process.env.ASSESSMENT_REPORT_COMMITTED_CONTEXT_ENABLED !== 'false'
  const hasFormAnswers = Boolean(envelope.formAnswers && envelope.formAnswers.length > 0)
  const { parent, children, frozen, reportParent } = await traceAssessmentPhase('report.frozen_context_load', async () => {
    const reportParent = reuseCommitted ? await loadWorkerReportParent(job.attemptId, hasFormAnswers) : undefined
    const loaded = await loadParent(job.attemptId, principal, reportParent ?? undefined, execution.studyReceipt)
    return { ...loaded, reportParent: reportParent ?? undefined }
  })
  assertReportJobIdentity(parent, { attemptEpoch: job.attemptEpoch, slotSetHash: job.slotSetHash, contextHash: job.contextHash })
  if (children.length !== envelope.units.length) throw failure('整份交卷单元数量不匹配')
  const referenceDb = children.length === 0 ? null : await traceAssessmentPhase('report.reference_batch', () => preloadFrozenReferenceDb(prisma as any, children.map(({ runtime }) => ({
    instrumentType: 'SCALE' as const, instrumentKey: runtime.instrumentKey, bindings: runtime.referenceBindings,
  }))))
  const childrenById = new Map(children.map(candidate => [candidate.child.id, candidate]))
  const units = envelope.units.map(unit => {
    const bound = childrenById.get(unit.assessmentId)
    if (!bound || bound.child.compositeItemId !== unit.itemId
      || unit.submissionId !== childSubmissionId(receipt.wholeSubmissionId!, unit.itemId)) throw failure('整份交卷单元身份不匹配')
    return { input: unit, child: bound.child, runtime: bound.runtime }
  })
  let committedScales: Awaited<ReturnType<typeof submitUnifiedScaleCollectionBatch>> = null
  // PR-1 (final-scale dedup): the collection batch is the default worker path —
  // it merges the completion transaction, the report-job lease lock and the
  // parent lock into one pass for all scale units. The flag remains only as an
  // explicit opt-out ('false'); an unset flag no longer falls back to the
  // per-unit loop.
  if (units.length > 0) {
    if (!referenceDb) throw failure('整份交卷量表参照缺失')
    const references = referenceDb
    if (process.env.ASSESSMENT_SCALE_COLLECTION_BATCH_ENABLED !== 'false') {
      const skipCollectionGuard = Boolean(reportParent) && parent.compositeAssessment.items.every(
        item => item.type !== 'SCALE' || ((item as any).standardCombinationSource == null && (item as any).standardCombination == null),
      )
      committedScales = await traceAssessmentPhase('report.units_batch', () => submitUnifiedScaleCollectionBatch(job, units, execution, references, { skipCollectionGuard }))
    } else {
      for (const unit of units) await traceAssessmentPhase('report.unit',
        () => submitUnifiedScaleAssessmentFinal(unit.input, unit.child, execution, references), unit.input.itemId)
    }
  }
  if (envelope.formAnswers && envelope.formAnswers.length > 0) {
    // X-04A: whole-envelope Form sections materialize through the same
    // authoritative chain as the stepped path (frozen admission, full
    // normalization, encrypted COLLECTION_FACTS, completed FORM_SECTION
    // snapshot) under the receipt lease fence; replays re-derive the same
    // per-section submission ids and hit the committed-replay guard.
    await traceAssessmentPhase('report.form_sections_materialize',
      () => materializeWholeFormSections(job, envelope.formAnswers!, execution, principal))
  }
  onVerifiedContext?.({ attemptId: job.attemptId, attemptEpoch: job.attemptEpoch,
    slotSetHash: job.slotSetHash, contextHash: job.contextHash,
    // Type-driven, not tied to the eight-scale fixture. Unsupported optional
    // cognitive/situational modules and any replay retain database recovery.
    ...(reportParent && reportParent.status === 'IN_PROGRESS' && committedScales
      && frozen.slots.every(slot => ['SCALE', 'FORM_SECTION'].includes(slot.unitType))
      && parent.compositeAssessment.items.every(item => ['SCALE', 'FORM'].includes(item.type))
      ? { committed: { submissionId: execution.submissionId, leaseToken: execution.leaseToken,
          parent: copyWholeCommittedReportParent(reportParent, committedScales.assessments,
            !hasTrainingVariantMetadata(reportParent) && !parent.compositeAssessment.reportPackageKey
              && !parent.compositeAssessment.analysisProtocolKey && parent.compositeAssessment.items.every(item => item.type === 'SCALE' && item.required)
              ? committedScales.committedUnits : undefined) } } : {}),
    units: new Map(children.map(({ child, runtime }) => [child.id, { attemptEpoch: child.attemptEpoch,
      runtimeSnapshotEncrypted: child.runtimeSnapshotEncrypted!, runtime }])) })
  return true
})

type WholeValidationManifest = {
  schemaVersion: 1 | 2;
  binding: { attemptId: string; attemptEpoch: number; slotSetHash: string; contextHash: string | null;
    userId: string | null; recoveryTokenHash: string | null };
  requiredFormSlots: string[];
  units: Array<{ itemId: string; assessmentId: string; definitionHash: string; admissionHash: string;
    trainingTiming?: TrainingTimingSnapshot; deadlineMs: number | null; rulesHash?: string; items?: WholeRuleItem[] }>;
  formSections?: Array<{
    sectionId: string;
    definitionHash: string;
    items: Array<{ id: string; required: boolean; formType: string }>;
  }>;
}
const responseKey = (value: string | number) => typeof value + ':' + String(value)
const isFormValueEmpty = (val: unknown) => {
  if (val === null || val === undefined) return true
  if (typeof val === 'string' && val.trim() === '') return true
  if (Array.isArray(val) && val.length === 0) return true
  return false
}

const prepareFromWholeManifest = (input: WholeQuestionnaireSubmitInput, manifest: WholeValidationManifest, rules: WholeRules[], principal: Principal, receivedAtMs: number) => {
  const sentUnitsById = new Map(input.units.map(unit => [unit.itemId, unit]))
  if (input.units.length !== manifest.units.length || sentUnitsById.size !== input.units.length) throw failure('问卷量表缺失或重复', 400)
  if (input.units.some(unit => unit.itemTimings !== undefined)) {
    const entries = input.units.flatMap(unit => Object.entries(unit.itemTimings ?? {}))
    if (entries.length > 3000 || Buffer.byteLength(JSON.stringify(entries), 'utf8') > 400000) {
      throw failure('整卷计时超过3000题或400KB预算', 400)
    }
  }
  const preparedUnits = []
  for (const [index, unit] of manifest.units.entries()) {
    const sent = sentUnitsById.get(unit.itemId)
    if (!sent || sent.definitionHash !== unit.definitionHash || (unit.deadlineMs !== null && receivedAtMs > unit.deadlineMs)) throw failure('量表冻结版本或完成期限不匹配')
    const plan = rules[index]
    const orderedAnswers = new Array<typeof sent.answers[number]>(plan.itemCodes.length)
    let requiredRemaining = plan.requiredCount
    for (const answer of sent.answers) {
      const item = plan.byItem.get(answer.itemCode)
      if (!item || orderedAnswers[item.position] !== undefined || !item.values.has(responseKey(answer.responseValue))) {
        throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '问卷答案包含重复题目、未知题目或无效选项', 400)
      }
      orderedAnswers[item.position] = answer
      if (item.required) requiredRemaining--
    }
    if (requiredRemaining > 0) throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '问卷有必答题未完成', 409)
    if (unit.trainingTiming || sent.itemTimings !== undefined) {
      normalizeTrainingScaleTiming(unit.trainingTiming, plan.itemCodes, sent.answers.map(answer => answer.itemCode), sent.itemTimings)
    }
    preparedUnits.push({ ...sent, assessmentId: unit.assessmentId, compositeAttemptId: manifest.binding.attemptId,
      submissionId: childSubmissionId(input.submissionId, unit.itemId), attemptEpoch: input.attemptEpoch,
      contextSnapshotHash: input.contextSnapshotHash, ...principal,
      answers: sent.answers.length === orderedAnswers.length ? orderedAnswers : orderedAnswers.filter(Boolean) })
  }

  const preparedForms: Array<{
    sectionId: string;
    definitionHash: string;
    answers: Array<{ formItemId: string; value: unknown; otherText?: string }>;
  }> = []

  const manifestForms = manifest.formSections ?? []
  const manifestFormsById = new Map(manifestForms.map(s => [s.sectionId, s]))

  if (input.formAnswers && input.formAnswers.length > 0) {
    if (new Set(input.formAnswers.map(section => section.sectionId)).size !== input.formAnswers.length) {
      throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '表单区段重复提交', 400)
    }
    for (const sentSec of input.formAnswers) {
      const secDef = manifestFormsById.get(sentSec.sectionId)
      if (!secDef) {
        throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '表单区段未在问卷定义中', 400)
      }
      if (sentSec.definitionHash !== secDef.definitionHash) {
        throw failure('表单冻结版本不匹配')
      }
      const itemMap = new Map(secDef.items.map(i => [i.id, i]))
      const answersMap = new Map<string, typeof sentSec.answers[number]>()
      for (const ans of sentSec.answers) {
        if (!itemMap.has(ans.formItemId) || answersMap.has(ans.formItemId)) {
          throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '表单答案包含重复题目或未知题目', 400)
        }
        answersMap.set(ans.formItemId, ans)
      }
      for (const item of secDef.items) {
        if (item.required) {
          const ans = answersMap.get(item.id)
          if (!ans || isFormValueEmpty(ans.value)) {
            throw new InstrumentFinalSubmitError('SUBMISSION_PAYLOAD_CONFLICT', '表单有必答题未完成', 409)
          }
        }
      }
      preparedForms.push({
        sectionId: secDef.sectionId,
        definitionHash: secDef.definitionHash,
        answers: secDef.items.flatMap(item => {
          const ans = answersMap.get(item.id)
          return ans ? [{ formItemId: item.id, value: ans.value, ...(ans.otherText !== undefined ? { otherText: ans.otherText } : {}) }] : []
        }),
      })
    }
  }

  return { units: preparedUnits, formAnswers: preparedForms }
}
