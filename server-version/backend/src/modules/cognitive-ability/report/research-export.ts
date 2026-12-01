import { createHmac } from 'node:crypto'
import { canonicalHash } from '../../assessment-runtime/canonical'
import type { CognitiveAbilityAgeBand, CognitiveAbilityProductId } from '../contract/manifest'
import { readCognitiveAbilityTaskFacts } from './facts'

type ExportAccess = { projectId: string; actorId: string; canExport: boolean }
export type CognitiveAbilityExportEvidence = {
  projectId: string
  subjectKey: string
  attemptKey: string
  ageBand: CognitiveAbilityAgeBand
  productId: CognitiveAbilityProductId
  batteryVersion: string
  formVersion: string
  bankVersion: string
  protocolVersion: string
  consentVersion: string
  consentState: 'AUTHORIZED' | 'WITHDRAWN' | 'UNAVAILABLE'
  frozenFacts: unknown
  // Ordinals come from the frozen option order, with explicit rights for each item.
  choiceOrdinals: ReadonlyMap<number, number>
  permittedItemIds: ReadonlySet<string>
  permittedResponseItemIds: ReadonlySet<string>
}
type ExportAudit = {
  projectId: string; actorId: string; exportHash: string; attemptCount: number; rowCount: number
}

/** A bounded page from the existing consent-aware research authority. Responses
 * are limited to permitted frozen ordinals. This never serializes source objects,
 * audio, free text, birth months, host metadata, stimuli or a correct key. */
export class ResearchExportOffsetError extends Error {
  constructor() { super('RESEARCH_EXPORT_PAGE_LIMIT') }
}

export async function exportCognitiveAbilityResearchPage(input: {
  access: ExportAccess
  projectSecret: Buffer
  evidence: readonly CognitiveAbilityExportEvidence[]
  offset?: number
  pageRows?: number
  recordAudit: (event: ExportAudit) => Promise<void>
}) {
  const { access, projectSecret } = input
  if (!access.canExport || !access.projectId || !access.actorId || projectSecret.length < 32) {
    throw new Error('RESEARCH_EXPORT_NOT_FOUND')
  }
  const offset = input.offset ?? 0
  const pageRows = input.pageRows ?? 1000
  if (input.evidence.length > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100_000
    || !Number.isSafeInteger(pageRows) || pageRows < 1 || pageRows > 1000) throw new Error('RESEARCH_EXPORT_PAGE_LIMIT')
  const pseudonym = (kind: string, value: string) => createHmac('sha256', projectSecret)
    .update(JSON.stringify([access.projectId, kind, value])).digest('hex').slice(0, 32)
  const sourceEvidence = new Set<string>()
  const rows = input.evidence.flatMap(row => {
    if (row.projectId !== access.projectId) throw new Error('RESEARCH_EXPORT_NOT_FOUND')
    if (row.consentState !== 'AUTHORIZED') return []
    if (!row.subjectKey || !row.attemptKey) throw new Error('RESEARCH_EXPORT_IDENTITY_MISMATCH')
    const record = readCognitiveAbilityTaskFacts(row.frozenFacts)
    if (record.facts.attemptId !== row.attemptKey) throw new Error('RESEARCH_EXPORT_IDENTITY_MISMATCH')
    const evidenceKey = JSON.stringify([row.attemptKey, record.facts.bindingHash])
    if (sourceEvidence.has(evidenceKey)) throw new Error('RESEARCH_EXPORT_DUPLICATE_EVIDENCE')
    sourceEvidence.add(evidenceKey)
    return record.facts.trials.flatMap(trial => {
      if (!row.permittedItemIds.has(trial.itemId)) return []
      const ordinal = row.permittedResponseItemIds.has(trial.itemId) && trial.itemStatus === 'VALID'
        ? row.choiceOrdinals.get(trial.sequenceIndex) ?? null : null
      if (ordinal !== null && (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > 100)) {
        throw new Error('RESEARCH_EXPORT_RESPONSE_INVALID')
      }
      return [{
        pseudonymId: pseudonym('subject', row.subjectKey), attemptId: pseudonym('attempt', row.attemptKey),
        ageBand: row.ageBand, productId: row.productId, batteryVersion: row.batteryVersion,
        taskId: record.facts.taskId, bankVersion: row.bankVersion, formVersion: row.formVersion,
        protocolVersion: row.protocolVersion, consentVersion: row.consentVersion, consentState: 'AUTHORIZED' as const,
        itemId: trial.itemId, familyId: trial.familyId, phase: trial.phase, sequenceIndex: trial.sequenceIndex,
        exposureMs: trial.exposureMs, responseMs: trial.responseMs, responseOrdinal: ordinal,
        activeDurationMs: record.facts.activeDurationMs, itemStatus: trial.itemStatus,
        validityReason: trial.validityReason, rawPoints: trial.rawPoints, maxPoints: trial.maxPoints,
        qualityFlags: trial.qualityFlags,
      }]
    })
  })
  if (offset > rows.length) throw new ResearchExportOffsetError()
  const selected: typeof rows = []
  let bytes = 0
  for (let index = offset; index < rows.length && selected.length < pageRows; index++) {
    const row = rows[index]
    const size = Buffer.byteLength(JSON.stringify(row), 'utf8')
    if (size > 768 * 1024) throw new Error('RESEARCH_EXPORT_PAGE_LIMIT')
    if (bytes + size + 1 > 768 * 1024) break
    bytes += size + 1
    selected.push(row)
  }
  const end = offset + selected.length
  const body = {
    schemaVersion: 1 as const,
    referenceMode: 'none' as const,
    codebook: {
      responseOrdinal: 'ONE_BASED_FROZEN_OPTION_ORDER',
      missing: 'NULL_WITH_ITEM_STATUS_AND_VALIDITY_REASON',
      pseudonyms: 'PROJECT_LOCAL',
    },
    rows: selected,
    nextOffset: end < rows.length ? end : null,
  }
  const exportHash = canonicalHash(body)
  await input.recordAudit({ projectId: access.projectId, actorId: access.actorId, exportHash,
    attemptCount: new Set(selected.map(row => row.attemptId)).size, rowCount: selected.length })
  return { ...body, exportHash }
}
