import {
  readCognitiveProfileArtifact,
  type CognitiveProfileArtifact,
} from '../../assessment-authorization/cognitive-profile-artifact'
import {
  readSelectedConfigurationBinding,
  type SelectedConfigurationBinding,
} from '../../assessment-authorization/selected-configuration'
import { canonicalHash } from '../../assessment-runtime/canonical'
import {
  buildCompositePublicationPlan,
  type CompositePublicationCognitiveSlot,
} from '../../assessment-runtime/composite-publication-plan'
import { compositeItemSlotKey } from '../../assessment-runtime/slot-set'
import { hashResolvedConfig } from '../../cognitive/profile-freeze'
import { resolveCognitiveFinalMaxTrials } from '../../cognitive/v2/final-submission-budget'
import { getCognitiveV2TaskDefinition } from '../../cognitive/v2/registry'
import { parseSessionConfigSnapshot } from '../../cognitive/v2/session-snapshot'
import {
  assertCognitiveAbilityAdmission,
  type CognitiveAbilityAdmissionEvidence,
} from '../contract/admission'
import {
  freezeCognitiveAbilityBinding,
  type CognitiveAbilityBinding,
} from '../contract/freeze'
import type { CognitiveAbilityTaskId } from '../contract/manifest'
import type { CognitiveAbilityUse } from '../contract/rights'
import { selectCognitiveAbilityBattery, type CognitiveAbilityPlanSelection } from './battery-plan'

type Battery = ReturnType<typeof selectCognitiveAbilityBattery>
type Scope = {
  product: CognitiveAbilityBinding['entryType']
  recipientId: string
  organizationId: string | null
}
type BatteryRelease = Pick<Battery, 'productId' | 'blueprintHash'> & {
  batteryVersion: string
  status: 'DRAFT' | 'PUBLISHED' | 'RETIRED'
  compositeId: string
  entryType: Scope['product']
}
export type CognitiveAbilityPublicationSource = {
  form: CognitiveAbilityPlanSelection['form']
  /** The exact native envelope budget for this verified form. A controlled
   * transcript may contain many observations in one native envelope. */
  expectedEnvelopeCount: number
  abilityBinding: CognitiveAbilityBinding
  selectedConfiguration: SelectedConfigurationBinding
  artifact: CognitiveProfileArtifact
  admission: CognitiveAbilityAdmissionEvidence
  slot: CompositePublicationCognitiveSlot
}

type CognitiveAbilityPublicationFailure =
  | 'BATTERY_RELEASE_UNAVAILABLE'
  | 'NATIVE_ENTRY_REQUIRED'
  | 'COMBINED_PROTOCOL_UNAVAILABLE'
  | 'SLOT_SOURCE_UNAVAILABLE'
  | 'SLOT_IDENTITY_MISMATCH'
  | 'DUPLICATE_NATIVE_SLOT'

export class CognitiveAbilityPublicationError extends Error {
  constructor(readonly code: CognitiveAbilityPublicationFailure, readonly slotKey?: string) {
    super(slotKey ? `${code}:${slotKey}` : code)
    this.name = 'CognitiveAbilityPublicationError'
  }
}

function prepareNativeSlot(
  source: CognitiveAbilityPublicationSource,
  battery: Battery,
  declaration: Battery['slots'][number],
  scope: Scope,
  use: CognitiveAbilityUse,
  now: Date,
): CompositePublicationCognitiveSlot {
  const { slot, abilityBinding, admission } = source
  const selected = readSelectedConfigurationBinding(source.selectedConfiguration, scope)
  const configuration = selected?.binding.configuration
  const expectedAuthorization = scope.product === 'TRAINING' ? 'COGNITIVE_PROFILE_USE' : 'EDUCATION_SOURCE_USE'
  if (!selected || configuration?.kind !== 'COGNITIVE_PROFILE'
    || selected.binding.authorization.kind !== expectedAuthorization || selected.bindingHash !== admission.grantHash) {
    throw new CognitiveAbilityPublicationError('SLOT_IDENTITY_MISMATCH', declaration.slotKey)
  }

  const artifact = readCognitiveProfileArtifact(source.artifact, configuration)
  const snapshot = parseSessionConfigSnapshot(slot.sessionSnapshot)
  const definition = getCognitiveV2TaskDefinition(snapshot.testType, snapshot.engineVersion, snapshot.scoringVersion)
  const nativeSlotKey = compositeItemSlotKey(slot.itemId, 'COGNITIVE')
  const identity = abilityBinding.assignedConfigIdentity
  const expectedIdentity = {
    configId: configuration.configId,
    testType: configuration.testType,
    configVersion: configuration.configVersion,
    engineVersion: configuration.engineVersion,
    scoringVersion: configuration.scoringVersion,
    reportVersion: configuration.reportDefinitionVersion,
    profile: configuration.profile,
  }
  const compound = declaration.taskIds.join('-') === 'T12-T13'
  const compoundIdentity = identity.testType === 'ecab_auditorydigitpair'
  if (compound !== compoundIdentity || (compound && (identity.engineVersion !== '1.0.0'
    || identity.scoringVersion !== '1.0.0' || source.expectedEnvelopeCount !== 1))) {
    throw new CognitiveAbilityPublicationError('SLOT_IDENTITY_MISMATCH', declaration.slotKey)
  }
  if (source.form !== battery.form || abilityBinding.productId !== battery.productId
    || abilityBinding.batteryVersion !== battery.batteryVersion || abilityBinding.ageBand !== battery.ageBand
    || abilityBinding.taskId !== declaration.taskIds[0] || abilityBinding.entryType !== scope.product
    || (declaration.formalCount !== null && abilityBinding.itemIds.length !== declaration.formalCount)
    || canonicalHash(identity) !== canonicalHash(expectedIdentity)
    || abilityBinding.reportVersion.sha256 !== configuration.reportHash
    || abilityBinding.normVersion !== null || abilityBinding.calibrationVersion !== null || abilityBinding.compositeVersion !== null) {
    throw new CognitiveAbilityPublicationError('SLOT_IDENTITY_MISMATCH', declaration.slotKey)
  }
  if (!slot.itemId || slot.slotKey !== nativeSlotKey || slot.unitType !== 'COGNITIVE' || slot.testType !== identity.testType
    || !definition || !Number.isSafeInteger(source.expectedEnvelopeCount) || source.expectedEnvelopeCount < 1
    || resolveCognitiveFinalMaxTrials(definition, snapshot.config) < source.expectedEnvelopeCount
    || slot.profile !== identity.profile || snapshot.runtimeGeneration !== 'UNIFIED_V1' || !snapshot.compiledRuntime
    || slot.definitionHash !== snapshot.configHash || slot.resolvedConfigHash !== configuration.resolvedConfigHash
    || hashResolvedConfig(snapshot.config) !== configuration.resolvedConfigHash
    || snapshot.protocolSignature !== configuration.protocolSignature
    || artifact.schemaVersion !== 2 || !artifact.execution
    || canonicalHash(snapshot.compiledRuntime) !== canonicalHash(artifact.execution.compiledRuntime)
    || canonicalHash(slot.compiledRuntime) !== canonicalHash(artifact.execution.compiledRuntime)
    || canonicalHash(snapshot.presentation ?? null) !== canonicalHash(artifact.execution.presentation)
    || !slot.frozenReport || canonicalHash(slot.frozenReport) !== configuration.reportHash
    || snapshot.referenceBindings?.length || slot.referenceSets?.length) {
    throw new CognitiveAbilityPublicationError('SLOT_IDENTITY_MISMATCH', declaration.slotKey)
  }
  const binding = freezeCognitiveAbilityBinding(abilityBinding)
  if (snapshot.cognitiveAbilityBinding && snapshot.cognitiveAbilityBinding.bindingHash !== binding.bindingHash) {
    throw new CognitiveAbilityPublicationError('SLOT_IDENTITY_MISMATCH', declaration.slotKey)
  }
  assertCognitiveAbilityAdmission({ binding, use, evidence: admission, now })
  return {
    ...slot,
    sessionSnapshot: parseSessionConfigSnapshot({ ...snapshot, cognitiveAbilityBinding: binding }),
    required: true,
  }
}

/** Compile a WHOLE_V2 plan for a verified recipient scope before START. The
 * caller loads the approved release and checks every native grant through the
 * existing entry services in its transaction. resolveSlot must validate the
 * approved private form, exact items and options against its native adapter.
 * This compiler cannot publish a
 * draft, replace those checks, save a template, or start an attempt.
 */
export async function compileCognitiveAbilityPublication(input: {
  selection: CognitiveAbilityPlanSelection
  compositeId: string
  scope: Scope
  use: CognitiveAbilityUse
  release: BatteryRelease | null
  now: Date
  resolveSlot(taskId: CognitiveAbilityTaskId, battery: Battery): Promise<CognitiveAbilityPublicationSource | null>
  resolveCombinedDigitSpan?(battery: Battery): Promise<CognitiveAbilityPublicationSource | null>
}) {
  const { compositeId, scope, release, use, now } = input
  if (scope.product === 'SURVEY') throw new CognitiveAbilityPublicationError('NATIVE_ENTRY_REQUIRED')
  const battery = selectCognitiveAbilityBattery(input.selection)
  if (!release || release.status !== 'PUBLISHED' || release.productId !== battery.productId
    || release.batteryVersion !== battery.batteryVersion || release.blueprintHash !== battery.blueprintHash
    || release.compositeId !== compositeId || release.entryType !== scope.product) {
    throw new CognitiveAbilityPublicationError('BATTERY_RELEASE_UNAVAILABLE')
  }
  // Child T12/T13 must be one real shared auditory protocol. Two independent
  // STARTs would change measurement and cannot be substituted for this slot.
  const combined = battery.slots.find(declaration => declaration.taskIds.length !== 1)
  if (combined && (combined.taskIds.join('-') !== 'T12-T13' || !input.resolveCombinedDigitSpan)) {
    throw new CognitiveAbilityPublicationError('COMBINED_PROTOCOL_UNAVAILABLE', combined.slotKey)
  }
  const slots: CompositePublicationCognitiveSlot[] = []
  const seen = new Set<string>()
  for (const [position, declaration] of battery.slots.entries()) {
    const source = declaration === combined
      ? await input.resolveCombinedDigitSpan!(battery)
      : await input.resolveSlot(declaration.taskIds[0], battery)
    if (!source) throw new CognitiveAbilityPublicationError('SLOT_SOURCE_UNAVAILABLE', declaration.slotKey)
    const slot = prepareNativeSlot(source, battery, declaration, scope, use, now)
    if (seen.has(slot.slotKey)) throw new CognitiveAbilityPublicationError('DUPLICATE_NATIVE_SLOT', declaration.slotKey)
    seen.add(slot.slotKey)
    slots.push({ ...slot, position })
  }
  return buildCompositePublicationPlan({ compositeId, title: battery.title, slots: structuredClone(slots) })
}
