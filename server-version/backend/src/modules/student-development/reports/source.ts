import type { Prisma } from '@prisma/client'
import { loadCompositePublicationPlan, type CompositePublicationCognitiveSlot, type CompositePublicationPlanV1,
  type CompositePublicationScaleSlot, type CompositePublicationSlotV1 } from '../../assessment-runtime/composite-publication-plan'
import { compositeFinalKeyString, type CompositeCognitiveUnitFactV1, type HydratedScaleUnitResult } from '../../assessment-runtime/composite-final.contract'
import { hydrateCompositeScaleUnitsBatch, readCompositeFinalFacts, readCompositeFinalFactsBatch,
  type LoadedCompositeFinalFacts } from '../../assessment-runtime/composite-final.reader'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { StudentDevelopmentError } from '../plans'
import { developmentReportSelection, historicalScaleContext } from './history'
import type { DevelopmentReportEdition } from './report-content'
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

function scaleMetrics(unit: DevelopmentReportUnit, source: HydratedScaleUnitResult, sourceResultHash: string,
  frozen: CompositePublicationScaleSlot, text: DevelopmentReportEdition['text']) {
  const { result } = source
  const context = historicalScaleContext(unit.tool, frozen.instrumentVersion)
  if (!context || context.informant !== unit.sourceRole
    || result.method.scoringVersion !== frozen.definition.scoring.scoringVersion
    || result.method.reportVersion !== frozen.definition.report.reportVersion
    || result.method.instrumentVersion !== frozen.instrumentVersion
    || result.references.length || result.method.referenceVersions.length) return missing()
  type ScaleFeedback = Record<'label' | 'highAnchor' | 'lowAnchor' | 'middleAnchor' | 'unavailable' | 'action', string>
  const labels: Record<string, Record<string, ScaleFeedback>> = text.feedback.scales
  const itemValues = new Map(result.itemScores.map(item => [item.itemCode, item.score]))
  const rowFlags = result.quality.flags
  return result.scores.map(score => {
    const feedback = labels[unit.tool]?.[score.key]
    if (!feedback || !score.answeredItems.every(id => itemValues.has(id))) return missing()
    const n = score.answeredItems.length
    const k = score.value
    const { lowMax, highMin } = text.feedback.cutpointsAreResponseAnchorsOnly
    return {
      ...descriptor(unit, score.key, feedback.label, k, {
        unit: '1-5', sourceHash: sourceResultHash, numerator: n ? score.answeredItems.reduce((sum, id) => sum + itemValues.get(id)!, 0) : null,
        plannedN: score.expectedItems.length, validN: n,
        exclusions: rowFlags, applicability: context.window, calculationVersion: frozen.definition.scoring.scoringVersion,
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

function taskSummary(tool: string, fact: CompositeCognitiveUnitFactV1, text: DevelopmentReportEdition['text']) {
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

function projectDevelopmentReport(entry: LoadedCompositeFinalFacts, plan: CompositePublicationPlanV1,
  scaleResults: Map<string, HydratedScaleUnitResult> | undefined) {
  const { meta, facts } = entry
  const { scope, slots, report } = developmentReportSelection(plan)
  const { text } = report
  if (plan.publicationHash !== meta.publicationHash || plan.compositeId !== meta.compositeId || plan.slotSetHash !== meta.slotSetHash
    || facts.executedSlotKeys.some(key => !plan.slots.some(slot => slot.slotKey === key))) return missing()
  const units = slots.map((slot, index): DevelopmentReportUnit => {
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
      return { ...unit, metrics: scaleMetrics(unit, scale, fact.sourceResultHash, frozen, text) }
    }
    if (fact.unitType === 'COGNITIVE' && frozen.unitType === 'COGNITIVE') {
      const pending = fact.quality.flags.pendingReview === true
      const quality: DevelopmentReportQuality = pending ? 'PENDING_REVIEW'
        : fact.quality.state === 'invalid' ? 'NOT_ESTIMABLE' : fact.quality.state === 'limited' ? 'PARTIAL' : 'OK'
      const unit = { ...base, quality, metrics: [], summary: taskSummary(slot.logicalTool, fact, text) }
      if (fact.quality.flags.ceiling === true) unit.summary.push('本题本不能进一步区分更高表现')
      if (pending) unit.summary.push(text.pendingReview)
      return { ...unit, metrics: cognitiveMetrics(unit, frozen, fact) }
    }
    // Form records and SJT trajectories do not enter score or narrative projections.
    return { ...base, quality: 'OK', summary: [], metrics: [] }
  })
  return { scope, report, title: plan.title, date: facts.completedAt, units } satisfies DevelopmentReportSource
}

export async function developmentReportFromFinal(tx: Tx, entry: LoadedCompositeFinalFacts) {
  const templates = publicTemplatesForDatabase(tx)
  const plan = await loadCompositePublicationPlan(entry.meta.publicationHash, templates)
  const scaleResults = await hydrateCompositeScaleUnitsBatch([entry], { templates })
  return projectDevelopmentReport(entry, plan, scaleResults.get(compositeFinalKeyString(entry.meta)))
}

type DevelopmentFinalBinding = {
  attemptId: string; attemptEpoch: number; publicationHash: string; organizationId: string;
}

function boundDevelopmentFinal(entry: LoadedCompositeFinalFacts | null | undefined, binding: DevelopmentFinalBinding) {
  if (!entry || entry.meta.publicationHash !== binding.publicationHash || entry.meta.organizationId !== binding.organizationId) return missing()
  return entry
}

export async function readDevelopmentFinal(tx: Tx, binding: DevelopmentFinalBinding) {
  return boundDevelopmentFinal(await readCompositeFinalFacts(tx, binding), binding)
}

/** The group caller has already verified current execution and consent authority for every binding. */
export async function readDevelopmentGroupSources(tx: Tx,
  bindings: readonly (DevelopmentFinalBinding & { publication: CompositePublicationPlanV1 })[]) {
  const finals = await readCompositeFinalFactsBatch(tx, bindings)
  const entries = bindings.map(binding => boundDevelopmentFinal(finals.get(compositeFinalKeyString(binding)), binding))
  const scaleResults = await hydrateCompositeScaleUnitsBatch(entries, { db: tx })
  return entries.map((entry, index) => ({
    view: projectDevelopmentReport(entry, bindings[index].publication, scaleResults.get(compositeFinalKeyString(entry.meta))),
    hash: entry.meta.factsHash,
  }))
}
