import { randomUUID } from 'node:crypto'
import type { MathSupportEpisode, Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import { compileCognitiveRuntime } from '../assessment-runtime/compiler'
import {
  buildCompositePublicationPlan, saveCompositePublicationPlan, type CompositePublicationSlotV1,
} from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import { getCognitiveRegistryEntry } from '../cognitive/cognitive.registry'
import { getCognitiveV2TaskDefinition } from '../cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../cognitive/v2/session-snapshot'
import { freezeAssignmentProfile, readFrozenReport } from '../cognitive/profile-freeze'
import { bandSchema, listMathSupportProfiles, mathSupportManifestHash, type MathSupportBand, type MathSupportRole } from './catalog'
import { planMathSupportSlots, type freezeMathSupportSelection } from './compile'
import { compileRequestSchema } from './contracts'
import { bindPlannedMathSupportMaterial, type MathSupportMaterialBinding } from './material-bindings'
import { mathSupportOpportunityBinding } from './adult-opportunity'
import { getMathSupportScaleDraft, mathSupportFrozenScale } from './scale-materials'
import { buildNativeMathSituationSlot } from './native-situation'
import { buildMathSupportFormSlot } from './form-materials'
import {
  getMathCoreType, mathCoreConfigVersion, mathCoreMaterialSha256, mathCoreVersion, type MathCoreConfig,
} from './core-identity'
import { bindMathCoreTask } from './core-materials'
import {
  getSchoolMathLearningType, mathLearningBand, mathLearningConfigVersion, mathLearningMaterialSha256, mathLearningVersion, defaultMathSupportAdministrationTimeZone, type MathLearningConfig,
} from './learning-identity'
import { bindMathLearningMaterial } from './learning-materials'
import type { EducationCognitiveLeaf } from '../education-tools/native-source.cognitive'
import { buildMathSupportReusedCognitive } from './reuse-cognitive'
import type { EducationStandardLeaf } from '../education-tools/public-source.standard'
import { buildMathSupportReusedScale, mathSupportReusePinSchema } from './reuse-measurements'
import { MathSupportEpisodeError } from './episode.service'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const schoolPilotGrantSchema = z.object({
  schoolId: z.string().guid(),
  manifestHash: digest,
  bands: z.array(bandSchema).nonempty(),
  expiresAt: z.iso.datetime(),
}).strict()

/** Only explicitly admitted School pilots may launch these original materials. */
export function assertMathSupportPilotAdmission(schoolId: string, band: string, manifestHash: string, now = new Date()) {
  let grants: z.infer<typeof schoolPilotGrantSchema>[]
  try {
    grants = z.array(schoolPilotGrantSchema).max(100).parse(JSON.parse(process.env.MATH_SUPPORT_SCHOOL_PILOT_GRANTS || '[]'))
  } catch {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_PILOT_CONFIG_INVALID')
  }
  if (!grants.some(grant => grant.schoolId === schoolId && grant.manifestHash === manifestHash
    && grant.bands.some(allowed => allowed === band) && new Date(grant.expiresAt) > now)) {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_PILOT_ADMISSION_REQUIRED')
  }
}

export function readMathSupportFrozenEpisode(row: MathSupportEpisode) {
  const snapshot = row.snapshot as ReturnType<typeof freezeMathSupportSelection> | null
  if (!snapshot || snapshot.schemaVersion !== 2 || snapshot.episodeId !== row.id || snapshot.schoolId !== row.schoolId
    || !digest.safeParse(snapshot.mathSupportManifestHash).success
    || snapshot.definition?.actualBand !== row.band || snapshot.definition.form !== row.form
    || snapshot.period?.id !== row.periodId || snapshot.retentionPolicy?.id !== row.retentionPolicyId
    || snapshot.snapshotHash !== row.snapshotHash || !digest.safeParse(snapshot.snapshotHash).success) {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  }
  if ([snapshot.reuseScalePins, snapshot.reuseCognitivePins].some(pins =>
    pins && !z.record(z.string(), mathSupportReusePinSchema).safeParse(pins).success))
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  const { snapshotHash, ...body } = snapshot
  if (canonicalHash(body) !== snapshotHash) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  return snapshot
}

export function assertMathSupportIntakeOpen(snapshot: Pick<ReturnType<typeof readMathSupportFrozenEpisode>, 'period'>, now = new Date()) {
  // School periods are calendar dates in the School product's operating time zone.
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)
  if (today < snapshot.period.startsOn || today > snapshot.period.endsOn)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_PERIOD_CLOSED')
}

export function prepareMathSupportRolePublication(row: MathSupportEpisode, role: MathSupportRole,
  reusedScales: ReadonlyMap<string, EducationStandardLeaf> = new Map(),
  reusedCognitive: ReadonlyMap<string, EducationCognitiveLeaf> = new Map()) {
  const snapshot = readMathSupportFrozenEpisode(row)
  const { definition, materialBindings } = snapshot
  if (snapshot.mathSupportManifestHash !== mathSupportManifestHash)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  return buildMathSupportRolePublication({ frozenAt: snapshot.frozenAt, definition, role, bindings: materialBindings[role],
    reusedScales, reusedCognitive })
}

export function prepareMathSupportSelfPublication(band: MathSupportBand, frozenAt: Date) {
  const profile = listMathSupportProfiles().find(choice => choice.band === band && choice.form === 'A')
  if (!profile) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  const definition = planMathSupportSlots(band, compileRequestSchema.parse({ protocolKey: profile.protocolKey, form: 'A',
    knowledgeStates: {}, accommodations: { neutralReadAloud: false, inputMode: 'SELF' }, includeTeacherSituations: true }))
  const bindings = definition.roles.TEACHER_CLASS.map(bindPlannedMathSupportMaterial)
  return { ...buildMathSupportRolePublication({ definition, frozenAt: frozenAt.toISOString(), role: 'TEACHER_CLASS', bindings }), bindings }
}

function buildMathSupportRolePublication(input: {
  definition: ReturnType<typeof planMathSupportSlots>; role: MathSupportRole; frozenAt: string;
  bindings: readonly MathSupportMaterialBinding[];
  reusedScales?: ReadonlyMap<string, EducationStandardLeaf>; reusedCognitive?: ReadonlyMap<string, EducationCognitiveLeaf>
}) {
  const { definition, role, bindings, frozenAt, reusedScales, reusedCognitive } = input
  const declared = definition.roles[role]
  if (declared.length !== bindings.length || declared.some((slot, index) =>
    canonicalHash(bindPlannedMathSupportMaterial(slot, index)) !== canonicalHash(bindings[index]))) {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  }
  const titles: Record<MathSupportRole, string> = {
    STUDENT: '数学学习记录', PARENT: '家庭数学学习支持记录',
    TEACHER_CLASS: '班级数学教学支持记录', TEACHER_OBSERVER: '学生数学学习观察记录',
  }
  const coverage: Array<{ slotKey: string; toolId: string; status: 'READY' | 'NOT_ADMINISTERED' | 'SOURCE_ADMISSION_PENDING'; materialBand: string }> = []
  const slots: CompositePublicationSlotV1[] = []
  for (const [position, slot] of declared.entries()) {
    const { tool, slotKey, materialBand } = slot
    const metadata = { slotKey, toolId: tool.id, materialBand }
    if (slot.state === 'NOT_ADMINISTERED') {
      coverage.push({ ...metadata, status: 'NOT_ADMINISTERED' })
      continue
    }
    if (tool.origin === 'REUSE') {
      const original = reusedScales?.get(slotKey)
      const native = reusedCognitive?.get(slotKey)
      if (original && role === 'STUDENT' && tool.kind === 'SCALE') {
        slots.push(buildMathSupportReusedScale(position, slotKey, original))
        coverage.push({ ...metadata, status: 'READY' })
      } else if (native && role === 'STUDENT' && tool.kind === 'COGNITIVE') {
        slots.push(buildMathSupportReusedCognitive({ position, slotKey, material: native, frozenAt }))
        coverage.push({ ...metadata, status: 'READY' })
      } else coverage.push({ ...metadata, status: 'SOURCE_ADMISSION_PENDING' })
      continue
    }
    if (tool.kind === 'FORM_SECTION') {
      slots.push(buildMathSupportFormSlot({ toolId: tool.id, slotKey, band: materialBand, position }).slot)
    } else if (tool.kind === 'SCALE') {
      const draft = getMathSupportScaleDraft(tool.id, materialBand)
      if ((role === 'STUDENT') !== (draft.sourceType === 'student'))
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
      slots.push({ unitType: 'SCALE', slotKey, itemId: randomUUID(), scaleId: tool.id,
        instrumentKey: tool.id, instrumentVersion: draft.identity.contentVersion, name: draft.title, title: draft.title,
        instruction: draft.instruction, position, required: false, definitionHash: draft.identity.definitionHash,
        definition: draft.definition, compiledRuntime: draft.runtime, referenceSets: [], mathSupportScale: mathSupportFrozenScale(draft) })
    } else if (tool.kind === 'SITUATIONAL' && (role === 'PARENT' || role === 'TEACHER_CLASS')) {
      slots.push(buildNativeMathSituationSlot({ toolId: tool.id, slotKey, band: materialBand, position }))
    } else if (role === 'STUDENT' && (tool.kind === 'COGNITIVE' || tool.kind === 'COGNITIVE_LEARNING')) {
      const engine = tool.engineVersion
      const scoring = tool.scoringVersion
      const coreType = engine && scoring && getMathCoreType(tool.testType ?? '', engine, scoring)
      const mathLearning = engine && scoring && getSchoolMathLearningType(tool.testType ?? '', engine, scoring)
      const type = coreType || mathLearning
      if (tool.kind === 'COGNITIVE_LEARNING' && !mathLearning)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_ROLE_RUNTIME_PENDING')
      const profile = 'standard'
      if (!type || !tool.form || !engine || !scoring || tool.form !== definition.form)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
      const { form } = tool
      const coreConfig: MathCoreConfig = {
        band: materialBand, form, materialDigest: mathCoreMaterialSha256,
        neutralReadAloud: definition.accommodations.neutralReadAloud,
        report: { reportVersion: mathCoreVersion, referenceMode: 'none' },
      }
      const learningConfig: MathLearningConfig | null = mathLearning ? {
        band: mathLearningBand.parse(materialBand), form, materialDigest: mathLearningMaterialSha256,
        ...(mathLearning === 'ml_math_restudy' ? {
          administrationTimeZone: definition.accommodations.administrationTimeZone ?? defaultMathSupportAdministrationTimeZone,
        } : {}),
        report: { reportVersion: mathLearningVersion, referenceMode: 'none' },
      } : null
      if (mathLearning && learningConfig) bindMathLearningMaterial(mathLearning, learningConfig)
      else bindMathCoreTask(tool.id, materialBand, form)
      const config = learningConfig ?? coreConfig
      const configVersion = learningConfig ? mathLearningConfigVersion(learningConfig) : mathCoreConfigVersion(coreConfig)
      const entry = getCognitiveRegistryEntry(type, engine, scoring)
      const cognitive = getCognitiveV2TaskDefinition(type, engine, scoring)
      if (configVersion !== tool.configVersion || !entry || !cognitive)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
      const compiledRuntime = compileCognitiveRuntime({ definition: cognitive, instrumentVersion: mathCoreVersion })
      const frozen = freezeAssignmentProfile({ entry, profile, baseConfig: config })
      const sessionSnapshot = createSessionConfigSnapshot({ definition: cognitive, configVersion, config: frozen.resolvedConfig,
        frozenAt: new Date(frozenAt), runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime } })
      slots.push({ unitType: 'COGNITIVE', slotKey, itemId: randomUUID(), testType: type, profile, position,
        title: entry.name, required: true, definitionHash: canonicalHash(sessionSnapshot), compiledRuntime,
        sessionSnapshot, resolvedConfigHash: frozen.resolvedConfigHash, frozenReport: readFrozenReport(frozen.resolvedReportSnapshotEncrypted) })
    } else {
      // An original tool missing its authoritative role runtime must not be silently left out of the visit.
      throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_ROLE_RUNTIME_PENDING')
    }
    coverage.push({ ...metadata, status: 'READY' })
  }
  if (!slots.length) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_ROLE_RUNTIME_PENDING')
  const context = slots[0]
  if (role !== 'STUDENT' && (context.unitType !== 'FORM_SECTION' || !context.required))
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FROZEN_PLAN_CHANGED')
  return { plan: buildCompositePublicationPlan({ compositeId: randomUUID(), title: titles[role], slots,
    ...(role === 'STUDENT' ? {} : { mathSupportOpportunity: mathSupportOpportunityBinding(context.slotKey) }),
  }), coverage }
}

export async function persistMathSupportRolePublication(tx: Prisma.TransactionClient, input: {
  plan: ReturnType<typeof buildCompositePublicationPlan>; creatorId: string; scopeId: string
}) {
  const { plan, creatorId, scopeId } = input
  await tx.compositeAssessment.create({ data: {
    id: plan.compositeId, code: 'math-support-' + plan.compositeId, name: plan.title,
    creationKey: 'math-support:' + scopeId + ':' + plan.compositeId,
    createdBy: creatorId, publicEnabled: false, productKind: 'ORGANIZATION_RESOURCE',
  } })
  return saveCompositePublicationPlan(plan, publicTemplatesForDatabase(tx))
}
