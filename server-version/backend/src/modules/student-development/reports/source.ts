import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { loadCompositePublicationPlan, type CompositePublicationCognitiveSlot, type CompositePublicationSlotV1 } from '../../assessment-runtime/composite-publication-plan'
import { compositeFinalKeyString, type CompositeCognitiveUnitFactV1, type HydratedScaleUnitResult } from '../../assessment-runtime/composite-final.contract'
import { hydrateCompositeScaleUnitsBatch, readCompositeFinalFacts, type LoadedCompositeFinalFacts } from '../../assessment-runtime/composite-final.reader'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, studentDevelopmentManifestHash, studentDevelopmentSelection } from '../plans'
import { studentDevelopmentScaleDraft } from '../scale-materials'
import { developmentReportIdentity, developmentReportText as text } from './report-content'
import type { DevelopmentReportMetric, DevelopmentReportQuality, DevelopmentReportSource, DevelopmentReportUnit } from './projection'

type Tx = Prisma.TransactionClient
const missing = (): never => { throw new StudentDevelopmentError('REPORT_RESTRICTED') }
const number = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null

function descriptor(unit: DevelopmentReportUnit, metricId: string, label: string, value: number | null, options: {
  unit: string; sourceHash: string; numerator?: number | null; plannedN?: number | null; presentedN?: number | null
  validN?: number | null; exclusions?: string[]; applicability?: string; calculationVersion: string
}): DevelopmentReportMetric {
  return {
    metricId, label, value, unit: options.unit, direction: 'descriptive', numerator: options.numerator ?? null,
    denominator: options.validN ?? null, plannedN: options.plannedN ?? null, presentedN: options.presentedN ?? null,
    answeredN: options.validN ?? null, validN: options.validN ?? null, exclusions: options.exclusions ?? [],
    qualityStatus: value === null ? 'NOT_ESTIMABLE' : unit.quality === 'NOT_ESTIMABLE' ? 'PARTIAL' : unit.quality,
    evidenceIds: [options.sourceHash], preciseVersion: unit.exactVersion, referenceId: null,
    applicability: options.applicability ?? unit.phase, calculationVersion: options.calculationVersion,
  }
}

function scaleMetrics(unit: DevelopmentReportUnit, source: HydratedScaleUnitResult, sourceResultHash: string, scope: DevelopmentReportSource['scope']) {
  const { result } = source
  const draft = studentDevelopmentScaleDraft(unit.tool, scope)
  if (result.method.scoringVersion !== draft.parameter.scoringVersion
    || result.method.reportVersion !== draft.identity.reportVersion
    || result.method.instrumentVersion !== draft.identity.contentVersion
    || result.references.length || result.method.referenceVersions.length) return missing()
  const itemValues = new Map(result.itemScores.map(item => [item.itemCode, item.score]))
  const rowFlags = result.quality.flags
  return result.scores.map(score => {
    const feedback = draft.report.labels[score.key]
    if (!feedback || !score.answeredItems.every(id => itemValues.has(id))) return missing()
    const n = score.answeredItems.length
    const k = score.value
    const { lowMax, highMin } = draft.report.anchors
    return {
      ...descriptor(unit, score.key, feedback.label, k, {
        unit: '1-5', sourceHash: sourceResultHash, numerator: n ? score.answeredItems.reduce((sum, id) => sum + itemValues.get(id)!, 0) : null,
        plannedN: score.expectedItems.length, validN: n,
        exclusions: rowFlags, applicability: draft.report.window, calculationVersion: draft.parameter.scoringVersion,
      }),
      qualityStatus: k === null ? 'NOT_ESTIMABLE' as const : n < score.expectedItems.length ? 'PARTIAL' as const : 'OK' as const,
      feedback: k === null ? feedback.unavailable : k <= lowMax ? feedback.lowAnchor : k >= highMin ? feedback.highAnchor : feedback.middleAnchor,
      ...(k === null ? {} : { action: feedback.action }),
    }
  })
}

function cognitiveDenominators(unit: DevelopmentReportUnit, fact: CompositeCognitiveUnitFactV1, metricId: string) {
  const read = (key: string) => number(fact.metrics[key])
  const group = /^(.+?)(?:Accuracy|Correct|Valid|Presented|Planned)$/.exec(metricId)?.[1]
  if (group && Object.prototype.hasOwnProperty.call(fact.metrics, group + 'Valid')) {
    return { numerator: read(group + 'Correct'), validN: read(group + 'Valid'), plannedN: read(group + 'Planned'), presentedN: read(group + 'Presented') }
  }
  if (unit.tool === 'M01') {
    if (['hardChoiceRate', 'hardChoices', 'validChoices'].includes(metricId)) return { numerator: read('hardChoices'), validN: read('validChoices'), plannedN: 12 }
    const reward = /^reward(?:Rate|N)([123])$/.exec(metricId)?.[1]
    if (reward) return { validN: read('rewardN' + reward), plannedN: 4 }
  }
  if (unit.tool === 'M02' && ['errors', 'validErrorChoices', 'reengageRate', 'retry', 'hint', 'switch', 'end', 'noChoice'].includes(metricId)) {
    const selections = [read('retry'), read('hint'), read('switch')]
    const numerator = metricId === 'reengageRate' && selections.every(n => n !== null)
      ? selections.reduce<number>((sum, n) => sum + n!, 0) : read(metricId)
    return { numerator, validN: read('validErrorChoices') }
  }
  if (unit.tool === 'M03') {
    if (['accuracy', 'correctN', 'validN'].includes(metricId)) return { numerator: read('correctN'), validN: read('validN'), plannedN: 24 }
    if (['calibrationBiasPP', 'brier', 'auc', 'pairs'].includes(metricId)) return { validN: read('pairs'), plannedN: 24 }
    const confidence = /^confidence(?:N|Correct|Rate)(0|25|50|75|100)$/.exec(metricId)?.[1]
    if (confidence) return { numerator: read('confidenceCorrect' + confidence), validN: read('confidenceN' + confidence) }
  }
  if (unit.tool === 'M04') {
    const matched = /^(selected|assigned)(?:Pre|Post|GainPP|Pairs)$/.exec(metricId)?.[1]
    if (matched) return { validN: read(matched + 'Pairs'), plannedN: 12 }
  }
  const groupRate = /^(.+?)(?:Rate|Correct|N)$/.exec(metricId)?.[1]
  if (groupRate) return { numerator: read(groupRate + 'Correct'), validN: read(groupRate + 'N') }
  return {}
}

function taskSummary(tool: string, fact: CompositeCognitiveUnitFactV1) {
  const notes = text.feedback.taskTexts
  const template = notes[tool as keyof typeof notes]
  if (!template || fact.quality.state === 'invalid' || tool === 'G05') return []
  const values: Record<string, number | null> = {
    correct: number(fact.metrics.totalCorrect), valid: number(fact.metrics.totalValid),
    hard: number(fact.metrics.hardChoices), choices: number(fact.metrics.validChoices),
  }
  if ((template.includes('{valid}') && !(values.valid && values.correct !== null))
    || (template.includes('{choices}') && !(values.choices && values.hard !== null))) return []
  return [template.replace(/\{(\w+)\}/g, (token, key: string) => values[key] === null || values[key] === undefined ? token : String(values[key]))]
}

function cognitiveMetrics(unit: DevelopmentReportUnit, slot: CompositePublicationCognitiveSlot, fact: CompositeCognitiveUnitFactV1) {
  const report = slot.frozenReport
  if (!report || fact.testType !== slot.testType || fact.itemId !== slot.itemId || fact.configVersion !== slot.sessionSnapshot.configVersion
    || fact.engineVersion !== slot.sessionSnapshot.engineVersion || fact.scoringVersion !== slot.sessionSnapshot.scoringVersion
    || fact.profile !== slot.profile || fact.references.length) return missing()
  const flags = Object.entries(fact.quality.flags).filter(([, enabled]) => enabled === true).map(([key]) => key)
  const reportKeys = [...new Set([...report.reportDefinition.primaryMetrics, ...report.reportDefinition.secondaryMetrics])]
  return reportKeys.flatMap(metricId => {
    const metric = report.metricDefinitions[metricId]
    if (!metric || metric.role === 'research_only' || metric.role === 'quality' || metric.direction !== 'descriptive'
      || !['ratio', 'score', 'count', 'level'].includes(metric.unit)) return []
    const value = number(fact.metrics[metricId])
    const metricUnit = metricId.endsWith('PP') ? 'pp' : metric.unit
    return [descriptor(unit, metricId, metric.label, value, {
      ...cognitiveDenominators(unit, fact, metricId), unit: metricUnit, sourceHash: fact.sourceResultHash,
      exclusions: flags, calculationVersion: fact.scoringVersion,
    })]
  })
}

function instrumentVersion(slot: CompositePublicationSlotV1) {
  if (slot.unitType === 'COGNITIVE') return [
    slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion, slot.sessionSnapshot.configVersion,
    slot.profile, slot.frozenReport?.reportDefinitionVersion ?? null,
  ].join('/')
  if (slot.unitType === 'SCALE') return [slot.instrumentKey, slot.instrumentVersion,
    slot.definition.scoring.scoringVersion, slot.definition.report.reportVersion].join('/')
  return slot.unitType === 'SITUATIONAL' ? [slot.instrumentKey, slot.instrumentVersion, slot.compiledRuntime.scorerVersion].join('/')
    : slot.definitionHash
}

export async function developmentReportFromFinal(tx: Tx, entry: LoadedCompositeFinalFacts) {
  const { meta, facts } = entry
  const plan = await loadCompositePublicationPlan(meta.publicationHash, publicTemplatesForDatabase(tx))
  const declaration = plan.studentDevelopment
  if (!declaration || !plan.studentDevelopmentReport
    || canonicalHash(plan.studentDevelopmentReport) !== canonicalHash(developmentReportIdentity)
    || plan.compositeId !== meta.compositeId || plan.slotSetHash !== meta.slotSetHash
    || declaration.declarationHash !== studentDevelopmentManifestHash) return missing()

  const { declarationHash: _hash, ...rawSelection } = declaration
  const scope = studentDevelopmentSelection.parse(rawSelection)
  const selected = selectStudentDevelopmentPlan(scope)
  if (selected.plan.maturity !== 'DRAFT_PILOT' || selected.slots.length !== plan.slots.length
    || facts.executedSlotKeys.some(key => !plan.slots.some(slot => slot.slotKey === key))) return missing()
  const scaleResults = (await hydrateCompositeScaleUnitsBatch([entry], { db: tx })).get(compositeFinalKeyString(meta))
  const units = selected.slots.map((slot, index): DevelopmentReportUnit => {
    const frozen = plan.slots[index]
    if (!frozen || frozen.unitType !== slot.family || frozen.slotKey !== slot.slotKey) return missing()
    const fact = facts.units[slot.slotKey]
    const config = frozen.unitType === 'COGNITIVE' ? frozen.sessionSnapshot.config as { band?: string; form?: string } : undefined
    if (slot.form !== 'fixed' && (!config || config.band !== scope.band || !['A', 'B'].includes(config.form ?? ''))) return missing()
    const form: DevelopmentReportUnit['form'] = slot.form === 'fixed' ? 'fixed' : config!.form as 'A' | 'B'
    const base = {
      slot: slot.slotKey, phase: slot.phase, tool: slot.logicalTool, title: frozen.title, required: slot.requiredForReport,
      form, sourceRole: scope.role, exactVersion: instrumentVersion(frozen),
    }
    if (!fact) return { ...base, quality: 'NOT_ESTIMABLE', metrics: [], summary: [text.unassessed] }
    if (fact.unitType !== slot.family) return missing()
    if (fact.unitType === 'SCALE' && frozen.unitType === 'SCALE') {
      const scale = scaleResults?.get(slot.slotKey)
      if (!scale || fact.scaleId !== frozen.scaleId || frozen.instrumentKey !== slot.logicalTool
        || fact.sourceDefinitionHash !== frozen.compiledRuntime.sourceDefinitionHash) return missing()
      const quality: DevelopmentReportQuality = scale.result.quality.status === 'invalid' ? 'NOT_ESTIMABLE'
        : scale.result.quality.status === 'limited' ? 'PARTIAL' : 'OK'
      const unit = { ...base, quality, summary: [], metrics: [] }
      return { ...unit, metrics: scaleMetrics(unit, scale, fact.sourceResultHash, scope) }
    }
    if (fact.unitType === 'COGNITIVE' && frozen.unitType === 'COGNITIVE') {
      const pending = fact.quality.flags.pendingReview === true
      const quality: DevelopmentReportQuality = pending ? 'PENDING_REVIEW'
        : fact.quality.state === 'invalid' ? 'NOT_ESTIMABLE' : fact.quality.state === 'limited' ? 'PARTIAL' : 'OK'
      const unit = { ...base, quality, metrics: [], summary: taskSummary(slot.logicalTool, fact) }
      if (fact.quality.flags.ceiling === true) unit.summary.push('本题本不能进一步区分更高表现')
      if (pending) unit.summary.push(text.pendingReview)
      return { ...unit, metrics: cognitiveMetrics(unit, frozen, fact) }
    }
    // Form records and SJT trajectories do not enter score or narrative projections.
    return { ...base, quality: 'OK', summary: [], metrics: [] }
  })
  return { scope, title: plan.title, date: facts.completedAt, units } satisfies DevelopmentReportSource
}

export async function readDevelopmentFinal(tx: Tx, binding: {
  attemptId: string; attemptEpoch: number; publicationHash: string; organizationId: string;
}) {
  const entry = await readCompositeFinalFacts(tx, binding)
  if (!entry || entry.meta.publicationHash !== binding.publicationHash || entry.meta.organizationId !== binding.organizationId) return missing()
  return entry
}
