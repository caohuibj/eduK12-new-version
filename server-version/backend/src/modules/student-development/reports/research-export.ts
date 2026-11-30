import { createHmac, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { decryptCompactField, encryptCompactField } from '../../assessment-runtime/compact-field-codec'
import { csvCell } from '../../reporting/export'
import { reportUnavailable } from './authority'
import { resolveDevelopmentResearchSource } from './service'

type Tx = Prisma.TransactionClient
const id = z.string().min(1).max(160)
const inputSchema = z.object({ organizationId: id, executionId: id, projectId: id, grantId: id }).strict()
export const developmentExportSelection = inputSchema.omit({ projectId: true })
const ticketSchema = inputSchema.extend({
  kind: z.literal('STUDENT_DEVELOPMENT_EXPORT_V1'), actorId: id, expiry: z.number().int(),
  reportHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict()
const ticketBudget = 16 * 1024
const ttl = 15 * 60_000
const columns = [
  'participant_project_id', 'plan_version', 'school_project_group', 'grade_band', 'subject', 'wave', 'role',
  'tool_key', 'precise_version', 'form', 'phase', 'slot', 'item_id', 'condition', 'presented', 'answered', 'valid',
  'selected_option_id', 'raw_response_if_authorized', 'correct', 'missing_reason', 'rt_ms_if_authorized', 'quality_flags',
  'metric_id', 'numerator', 'denominator', 'value', 'unit', 'reviewer_status', 'norm_ref',
]

function aliases(projectId: string) {
  const secret = process.env.ASSET_SIGNING_SECRET
  if (!secret || secret.length < 32) return reportUnavailable()
  return (kind: string, key: string) => createHmac('sha256', secret)
    .update(JSON.stringify(['STUDENT_DEVELOPMENT_EXPORT_V1', projectId, kind, key])).digest('hex').slice(0, 24)
}

async function auditDownload(tx: Tx, actorId: string, scope: { projectId: string; organizationId: string; executionId: string }, action: string) {
  const id = randomUUID()
  await tx.organizationGovernanceAudit.create({ data: {
    id, actorUserId: actorId, organizationId: scope.organizationId, action, domainEventId: id,
    targetType: 'StudentDevelopmentResearchExport', targetId: canonicalHash([scope.projectId, scope.executionId]),
    payload: { purpose: 'DEIDENTIFIED_STUDENT_DEVELOPMENT_RESEARCH' },
  } })
}

export async function prepareDevelopmentExport(tx: Tx, actorId: string, input: z.infer<typeof inputSchema>, now = new Date()) {
  const { report } = await resolveDevelopmentResearchSource(tx, actorId, input)
  const data = { ...input, kind: 'STUDENT_DEVELOPMENT_EXPORT_V1' as const, actorId, expiry: now.getTime() + ttl,
    reportHash: canonicalHash(report) }
  const ticket = encryptCompactField(data, ticketBudget)
  await auditDownload(tx, actorId, input, 'STUDENT_DEVELOPMENT_EXPORT_PREPARED')
  return { ticket, expiresAt: new Date(data.expiry).toISOString() }
}

export async function downloadDevelopmentExport(tx: Tx, actorId: string, projectId: string, encrypted: string, now = new Date()) {
  let data: z.infer<typeof ticketSchema>
  try { data = ticketSchema.parse(decryptCompactField(encrypted, ticketBudget)) }
  catch { return reportUnavailable() }
  if (data.actorId !== actorId || data.projectId !== projectId || data.expiry <= now.getTime() || data.expiry > now.getTime() + ttl) {
    return reportUnavailable()
  }
  const { source, report } = await resolveDevelopmentResearchSource(tx, actorId, data)
  if (canonicalHash(report) !== data.reportHash) return reportUnavailable()
  const alias = aliases(projectId)
  const identity = [alias('participant', source.subjectUserId), report.header.version, alias('group', source.organizationId),
    report.header.band, report.header.subject, alias('wave', source.runId)]
  const rows = report.units.flatMap(unit => unit.metrics.map(metric => [
    ...identity, unit.sourceRole, unit.tool, metric.preciseVersion, unit.form, unit.phase, unit.slot,
    null, metric.applicability, metric.presentedN, metric.answeredN, metric.validN, null, null, null,
    metric.exclusions.join('|'), null, metric.qualityStatus, metric.metricId, metric.numerator, metric.denominator,
    metric.value, metric.unit, unit.quality === 'PENDING_REVIEW' ? unit.quality : null, metric.referenceId,
  ]))
  if (rows.some(row => row.length !== columns.length)) throw new Error('Student development export column mismatch')
  const csv = [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  const codebook = report.units.flatMap(unit => unit.metrics.map(metric => ({
    tool: unit.tool, metricId: metric.metricId, label: metric.label, unit: metric.unit, direction: metric.direction,
    version: metric.preciseVersion, calculationVersion: metric.calculationVersion,
  })))
  await auditDownload(tx, actorId, data, 'STUDENT_DEVELOPMENT_EXPORT_DOWNLOADED')
  return { csv, codebook, manifest: { version: 1, templateVersion: report.header.templateVersion,
    rowCount: rows.length, material: 'PROJECT_LOCAL_PSEUDONYMS', hash: canonicalHash([csv, codebook]) } }
}
