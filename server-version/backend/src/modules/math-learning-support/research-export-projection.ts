import { createHash, createHmac } from 'node:crypto'
import { prisma } from '../../config/database'
import { assertExportLimits } from '../../services/exportStorage'
import type { CompositePublicationSlotV1 } from '../assessment-runtime/composite-publication-plan'
import type { CompositeUnitFactV1, CompositeUnitRawV1 } from '../assessment-runtime/composite-final.contract'
import { decodeCompositeFinalFacts, decodeCompositeFinalRaw } from '../assessment-runtime/composite-final.codec'
import { buildZipStore } from '../cognitive/export-zip'
import { calculateScoreRanges } from '../scale/scale-scoring'
import type { MathSupportResearchExportOptions } from './export-contract'
import { readMathSupportDimensions } from './report-payload'
import { researchExportDenied } from './research-export-authority'
import { loadMathSupportExportDocuments } from './research-export'
import {
  mathSupportExportCsv, mathSupportScoreColumns, writeMathSupportExportZip,
} from './status-export'

type Score = { key: string; value: number | null; unit: string; valid: number; planned: number; reason?: string }
const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const scoreSources = {
  ml_math_challenge: [['challengeChoiceRate', 'ratio', 'validChoices', 12, 'INSUFFICIENT_VALID_CHOICES']],
  ml_math_reengage: [['reengageRate', 'ratio', 'errorOpportunities', 'planned', 'INSUFFICIENT_ERROR_OPPORTUNITIES'],
    ['retryAccuracy', 'ratio', 'validRetryResponses', 'reengaged', 'INSUFFICIENT_VALID_RETRIES']],
  ml_math_monitor: [['accuracy', 'ratio', 'validAnswers', 8, 'NO_VALID_ANSWERS'],
    ['brier', 'probability_error', 'pairedN', 8, 'CALIBRATION_UNAVAILABLE'],
    ['biasPP', 'percentage_points', 'pairedN', 8, 'CALIBRATION_UNAVAILABLE'],
    ['absoluteErrorPP', 'percentage_points', 'pairedN', 8, 'CALIBRATION_UNAVAILABLE'],
    ['auc', 'ratio', 'pairedN', 8, 'RANKING_UNAVAILABLE']],
  ml_math_restudy: [['selfPairedGainPp', 'percentage_points', 'selfPairedN', 12, 'INCOMPLETE_PAIRED_ROUND'],
    ['assignedPairedGainPp', 'percentage_points', 'assignedPairedN', 12, 'INCOMPLETE_PAIRED_ROUND'],
    ['selfWeakSelectionCoverage', 'ratio', 'selfSelectedWeakN', 4, 'NO_OBSERVED_ERRORS'],
    ['gainDifferencePp', 'percentage_points', 'pairedRounds', 2, 'BETWEEN_ROUND_COMPARISON_UNAVAILABLE']],
} satisfies Record<string, Array<[string, string, string, string | number, string]>>

function readScore(key: string, value: unknown, unit: string, valid: unknown, planned: unknown, reason: string): Score {
  if (!whole(valid) || !whole(planned) || valid > planned
    || (value !== null && (typeof value !== 'number' || !Number.isFinite(value)))) throw researchExportDenied()
  return { key, value, unit, valid, planned, ...(value === null ? { reason } : {}) }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function scores(slot: CompositePublicationSlotV1, fact: CompositeUnitFactV1): Score[] {
  if (slot.unitType === 'SCALE' && fact.unitType === 'SCALE') {
    if (slot.mathSupportScale) return readMathSupportDimensions(slot.mathSupportScale.dimensions, fact).map(({ dimension, metric }) =>
      readScore(dimension.id, metric.value, metric.unit, metric.validN, metric.plannedN, 'INSUFFICIENT_VALID_ITEMS'))
    const caps = slot.mathSupportReuse?.research
    if (!caps?.numericScores || !caps.resultQualityDetails) return []
    const ranges = calculateScoreRanges(slot.definition)
    return slot.definition.scoring.scores.map((definition, index) => {
      const range = ranges.get(definition.key)
      const [value, , , used] = fact.scores[index]
      if (!range || definition.source.type !== 'items') throw researchExportDenied()
      const planned = definition.source.items.length
      return readScore(definition.key, value, range.min + '–' + range.max,
        used?.length ?? (value === null ? 0 : planned), planned, 'INSUFFICIENT_VALID_ITEMS')
    })
  }
  if (slot.unitType === 'SITUATIONAL' && fact.unitType === 'SITUATIONAL') {
    const situation = record(fact.scores.mathSupportSituation)
    if (situation.identityHash !== slot.mathSupportSituation?.identityHash || !Array.isArray(situation.scenes)) throw researchExportDenied()
    return situation.scenes.flatMap(scene => {
      if (scene.mode !== 'single_choice') return []
      return [readScore(scene.scenarioId + '.case_judgment', scene.correct === null ? null : Number(scene.correct),
        'case_correct', scene.correct === null ? 0 : 1, 1, scene.selection?.missingReason ?? 'ITEM_UNANSWERED')]
    })
  }
  if (slot.unitType !== 'COGNITIVE' || fact.unitType !== 'COGNITIVE') return []
  const metrics = fact.metrics
  const rows = scoreSources[fact.testType as keyof typeof scoreSources]
  if (rows) {
    const counts: Record<string, unknown> = { ...metrics }
    if (fact.testType === 'ml_math_restudy') {
      counts.pairedRounds = Number(typeof metrics.selfPairedGainPp === 'number') + Number(typeof metrics.assignedPairedGainPp === 'number')
      counts.selfSelectedWeakN = typeof metrics.selfWeakN === 'number' ? Math.min(4, metrics.selfWeakN) : 0
    }
    return rows.map(([key, unit, valid, planned, reason]) => readScore(key, metrics[key], unit, counts[valid],
      typeof planned === 'number' ? planned : counts[planned], reason))
  }
  return [readScore('accuracy', metrics.accuracy, 'ratio', metrics.valid, metrics.planned, 'INSUFFICIENT_VALID_ITEMS')]
}

const fixedKey = /^[a-zA-Z0-9_.:@-]{1,180}$/
const safeCode = (value: unknown) => typeof value === 'string' && fixedKey.test(value)
const primaryContext = ['single_choice', 'multi_choice', 'single_select', 'multi_select', 'number', 'integer', 'select', 'radio', 'checkbox']
const responseColumns = ['pseudonymous_subject_id', 'episode_id', 'respondent_purpose', 'respondent_pseudonym',
  'slot_key', 'source_final_id', 'item_id', 'response_value', 'missing_reason']

function responses(slot: CompositePublicationSlotV1, raw: CompositeUnitRawV1) {
  if (slot.unitType === 'SCALE' && raw.unitType === 'SCALE')
    return raw.codes.map((code, index) => {
      const value = raw.values[index]
      const reason = typeof value === 'string' && value.startsWith('math-support:missing:') ? value.split(':')[2] : null
      return [code, reason ? null : value, reason]
    })
  if (slot.unitType === 'FORM_SECTION' && raw.unitType === 'FORM_SECTION') {
    return raw.answers.flatMap(answer => {
      const field = slot.section.items.find(item => item.id === answer.formItemId)
      if (!field || !primaryContext.includes(field.formType) || field.contextKey) return []
      const value = answer.value
      if (value === null || (typeof value === 'object' && !Array.isArray(value))) return [[answer.formItemId, null, 'NO_RECORDED_VALUE']]
      if (Array.isArray(value) && value.every(safeCode)) return [[answer.formItemId, JSON.stringify(value), null]]
      return typeof value === 'number' || safeCode(value) ? [[answer.formItemId, value, null]] : []
    })
  }
  if (slot.unitType === 'SITUATIONAL' && raw.unitType === 'SITUATIONAL') {
    return slot.definition.scenes.flatMap(scene => scene.channels.flatMap(channel => {
      if (channel.responseType !== 'SINGLE_CHOICE') return []
      const id = scene.sceneKey + ':' + channel.channelKey
      const value = raw.responses[id]
      if (value === undefined) return [[id, null, 'ITEM_UNANSWERED']]
      if (!channel.options?.some(option => option.optionKey === value)) throw researchExportDenied()
      const reason = value === 'not_exposed' ? 'UNABLE_TO_JUDGE' : value === 'declined' ? 'DECLINED' : null
      return [[id, reason ? null : value, reason]]
    }))
  }
  return []
}

const eventFields = new Set([
  'itemId', 'optionKey', 'choice', 'value', 'status', 'outcome', 'elapsedMs', 'durationMs', 'visibleMs', 'timely',
  'first', 'decision', 'retry', 'judgment', 'answer', 'round', 'condition', 'side', 'tier', 'offer', 'execution', 'selected',
  'selectedTier', 'selectedSide', 'decisionLatencyMs', 'pre', 'post', 'pretest', 'posttest', 'initial', 'restudy',
  'cardId', 'selectedIds', 'feedbackViewed', 'feedbackOpened', 'cardIds', 'completed', 'exposureValid',
])
function projectEvent(input: unknown): unknown {
  if (input === null || typeof input === 'boolean' || typeof input === 'number' || safeCode(input)) return input
  if (Array.isArray(input)) return input.map(projectEvent)
  return Object.fromEntries(Object.entries(record(input)).filter(([key]) => eventFields.has(key)).map(([key, value]) => [key, projectEvent(value)]))
}

function events(raw: CompositeUnitRawV1) {
  if (raw.unitType !== 'COGNITIVE') return []
  return raw.trials.flatMap(trial => {
    const payload = record(record(trial).payload)
    const state = record(payload.state)
    return ['trials', 'records', 'rounds', 'calibration', 'study'].flatMap(key => {
      const entries = state[key] ?? payload[key]
      return Array.isArray(entries) ? entries.map((entry, index) => ({ phase: key, index: index + 1, data: projectEvent(entry) })) : []
    })
  })
}

function rolePurpose(role: string, slot: CompositePublicationSlotV1, toolKey: string) {
  if (role === 'PARENT') {
    if (slot.unitType === 'FORM_SECTION') return 'PARENT_CONTEXT'
    return toolKey.startsWith('math_parent_observer_') ? 'PARENT_OBSERVATION' : 'PARENT_SELF_SUPPORT'
  }
  if (role === 'TEACHER_CLASS' || role === 'TEACHER_OBSERVER') return role
  if (slot.unitType === 'FORM_SECTION') return 'STUDENT_CONTEXT'
  return slot.unitType === 'SCALE' ? 'STUDENT_SELF' : 'STUDENT_TASK'
}

export async function saveMathSupportResearchExport(options: MathSupportResearchExportOptions, batchId: string, generation: number) {
  const documents = await loadMathSupportExportDocuments(options)
  const key = process.env.DATA_PSEUDONYM_KEY ?? ''
  if (!/^[a-f0-9]{64}$/i.test(key)) throw researchExportDenied()
  const pseudonym = (context: string, id: string) => createHmac('sha256', Buffer.from(key, 'hex'))
    .update(JSON.stringify(['math-support-research-v1', options.schoolId, options.projectId, context, id])).digest('hex')
  const includeRaw = options.profile === 'AUTHORIZED_RAW'
  const episodes = new Map<string, unknown[]>()
  const sourceRows: unknown[][] = [], scoreRows: unknown[][] = [], responseRows: unknown[][] = []
  const eventRows: object[] = []

  for (const { source, scope } of documents) {
    const where = { attemptId_attemptEpoch: { attemptId: scope.attemptId, attemptEpoch: scope.epoch } }
    const row = await prisma.compositeAttemptFinal.findUniqueOrThrow({ where, select: {
      factsCipher: true, factsHash: true, ...(includeRaw ? { rawCipher: true, rawHash: true } : {}),
    } })
    if (row.factsHash !== scope.factsHash) throw researchExportDenied()
    const facts = decodeCompositeFinalFacts(row.factsCipher, row.factsHash)
    if (facts.attemptId !== scope.attemptId || facts.attemptEpoch !== scope.epoch || facts.publicationHash !== source.plan.publicationHash
      || facts.completedAt !== source.final.completedAt.toISOString()) throw researchExportDenied()
    const fact = facts.units[scope.slotKey]
    const episodicId = source.role === 'TEACHER_CLASS' ? 'class:' + scope.attemptId : options.episodeId
    const episodeId = pseudonym('episode', episodicId)
    const subject = pseudonym('person', source.subjectId), respondent = pseudonym('person', source.respondentId)
    const final = pseudonym('final', scope.attemptId + ':' + scope.epoch)
    const { binding, slot } = source
    const purpose = rolePurpose(source.role, slot, binding.toolKey)
    const form = binding.form ?? (source.role === 'STUDENT' ? options.form : null)
    episodes.set(episodeId, [episodeId, options.revision, options.status, binding.materialBand, form, options.kitVersion, options.createdAt])
    const toolId = [binding.toolKey, binding.contentVersion, binding.engineVersion, binding.scoringVersion,
      slot.unitType === 'SCALE' && slot.mathSupportReuse ? slot.mathSupportReuse.parameterVersion : binding.parameterVersion,
      slot.unitType === 'SCALE' && slot.mathSupportReuse ? slot.mathSupportReuse.reportVersion : binding.reportVersion]
    sourceRows.push([episodeId, purpose, respondent, final, scope.slotKey, ...toolId, binding.materialBand, form,
      scope.definitionHash, scope.factsHash, fact?.sourceResultHash, fact ? 'FINAL' : 'NOT_ADMINISTERED', facts.completedAt])
    if (!fact) continue
    if (fact.unitType !== slot.unitType) throw researchExportDenied()
    for (const metric of scores(slot, fact)) {
      scoreRows.push([subject, episodeId, purpose, respondent, ...toolId, binding.materialBand, form,
        metric.key, metric.value, metric.unit, metric.valid, metric.planned,
        metric.value === null ? 'unavailable' : metric.valid < metric.planned ? 'limited' : 'complete', metric.reason, final, facts.completedAt])
    }
    if (!includeRaw) continue
    if (!row.rawCipher || !row.rawHash) throw researchExportDenied()
    const raw = decodeCompositeFinalRaw(row.rawCipher, row.rawHash)
    if (raw.attemptId !== scope.attemptId || raw.attemptEpoch !== scope.epoch || raw.payloadHash !== source.final.payloadHash || raw.completedAt !== facts.completedAt)
      throw researchExportDenied()
    const unit = raw.units[scope.slotKey]
    if (!unit || unit.unitType !== slot.unitType) throw researchExportDenied()
    for (const response of responses(slot, unit)) responseRows.push([subject, episodeId, purpose, respondent, scope.slotKey, final, ...response])
    for (const event of events(unit)) eventRows.push({
      pseudonymous_subject_id: subject, episode_id: episodeId, respondent_purpose: purpose,
      respondent_pseudonym: respondent, source_final_id: final, slot_key: scope.slotKey, ...event,
    })
  }

  const tables = [
    { name: 'episodes.csv', columns: ['episode_id', 'revision', 'status', 'band', 'form', 'kit_version', 'snapshot_at'], rows: [...episodes.values()] },
    { name: 'source_index.csv', columns: ['episode_id', 'respondent_purpose', 'respondent_pseudonym', 'source_final_id',
      'slot_key', 'tool_key', 'C', 'E', 'S', 'P', 'R', 'band', 'form', 'definition_hash', 'facts_hash', 'result_hash', 'coverage_status', 'computed_at'], rows: sourceRows },
    { name: 'scores.csv', columns: mathSupportScoreColumns, rows: scoreRows },
    { name: 'actions.csv', columns: ['episode_id', 'owner_role', 'status', 'revision'], rows: [] },
    ...(includeRaw ? [{ name: 'responses.csv', columns: responseColumns, rows: responseRows }] : []),
  ]
  for (const table of tables) assertExportLimits({ records: table.rows.length, fields: table.columns.length })
  assertExportLimits({ records: eventRows.length })
  const entries = tables.map(table => ({ name: table.name, data: mathSupportExportCsv(table.columns, table.rows) }))
  if (includeRaw) entries.push({ name: 'task_events.ndjson', data: eventRows.map(row => JSON.stringify(row) + '\n').join('') })
  entries.push({ name: 'README.txt', data: '数学学习支持研究项目导出。\n编号仅用于同一获准项目内的连接。\n空分数附有缺失原因。题项保留编码。\n自由文本和操作密钥未纳入。行动记录使用独立实施状态入口。\n' },
    { name: 'codebook.json', data: JSON.stringify({ schemaVersion: 1, profile: options.profile,
      tables: Object.fromEntries(tables.map(table => [table.name, { columns: table.columns, rowCount: table.rows.length }])),
      ...(includeRaw ? { taskEvents: { format: 'ndjson', rowCount: eventRows.length } } : {}),
      missingValues: '空字段配合 missing_reason。零分与零次是有效值。',
    }, null, 2) + '\n' })
  entries.push({ name: 'manifest.json', data: JSON.stringify({ schemaVersion: 1, profile: options.profile, projectId: options.projectId,
    snapshotAt: options.createdAt, files: entries.map(entry => ({ name: entry.name, bytes: Buffer.byteLength(entry.data, 'utf8'),
      sha256: createHash('sha256').update(entry.data, 'utf8').digest('hex') })),
  }, null, 2) + '\n' })
  const bytes = buildZipStore(entries)
  assertExportLimits({ bytes: bytes.length })
  return writeMathSupportExportZip(options.episodeId, batchId, generation, bytes)
}
