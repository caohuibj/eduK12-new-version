import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { exportRoot, validateStorageKey } from '../../services/exportArtifactService'
import { assertExportLimits } from '../../services/exportStorage'
import { buildZipStore } from '../cognitive/export-zip'
import { csvCell } from '../reporting/export'
import { loadCurrentPrincipal } from '../organization/principal'
import { inactiveAccountMessage } from '../../utils/accountStatus'
import { assertEditor, MathSupportEpisodeError } from './episode.service'
import { roleSchema } from './catalog'
import { mathSupportStatusExportOptionsSchema, type MathSupportStatusExportOptions } from './export-contract'

const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_EXPORT_UNAVAILABLE')
const denied = () => new MathSupportEpisodeError(403, 'MATH_SUPPORT_EXPORT_NOT_AUTHORIZED')
type Actor = Pick<AuthenticatedPrincipal, 'userId' | 'platformRole' | 'role' | 'accountDomain' | 'tokenVersion'>

export async function requireMathSupportExportAuthority(actor: Actor, episodeId: string) {
  if (actor.accountDomain !== 'SCHOOL' || (actor.role !== 'TEACHER' && actor.role !== 'ADMIN')) throw unavailable()
  const episode = await prisma.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode) throw unavailable()
  const access = await assertEditor(prisma, actor, episode)
  if (access.orgRole !== 'ORG_ADMIN' && episode.responsibleActorId !== actor.userId) throw unavailable()
  if (!access.capabilities.includes('REPORT_EXPORT') || access.explicitDenies.some(flag =>
    ['EDUCATION_ACCESS', 'HUISCHOOL_ACCESS', 'REPORT_READ', 'REPORT_EXPORT'].includes(flag))) throw denied()
  if (episode.status === 'CANCELLED') throw unavailable()
  return episode
}

export async function materializeMathSupportStatusExport(actor: Actor, episodeId: string, revision: number, requestedScope: string[]) {
  const episode = await requireMathSupportExportAuthority(actor, episodeId)
  if (episode.revision !== revision) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
  const sourceScope = z.array(roleSchema).max(4).parse(requestedScope).sort()
  const [roles, classroom, actions] = await Promise.all([
    prisma.mathSupportRoleLink.findMany({ where: { episodeId }, select: { role: true, status: true, coverage: true },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }] }),
    episode.classContextId ? prisma.mathSupportClassContext.findUnique({
      where: { id: episode.classContextId }, select: { status: true, coverage: true },
    }) : null,
    prisma.mathSupportAction.findMany({ where: { episodeId }, select: { status: true, ownerRole: true, revision: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ])
  const current = await requireMathSupportExportAuthority(actor, episodeId)
  if (current.revision !== revision || current.snapshotHash !== episode.snapshotHash)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
  const assignments = [...roles, ...(classroom ? [{ role: 'TEACHER_CLASS', ...classroom }] : [])]
    .filter(row => !sourceScope.length || sourceScope.some(role => role === row.role))
  return mathSupportStatusExportOptionsSchema.parse({
    schemaVersion: 1, profile: 'STATUS_ONLY', schoolId: episode.schoolId, episodeId, actorId: actor.userId,
    revision, snapshotHash: episode.snapshotHash, createdAt: episode.updatedAt.toISOString(), sourceScope,
    status: episode.status, band: episode.band, form: episode.form, kitVersion: episode.kitVersion, assignments, actions,
  })
}

export async function revalidateMathSupportExportActor(options: Pick<MathSupportStatusExportOptions, 'actorId' | 'episodeId' | 'schoolId' | 'snapshotHash'>, version: number, role: string) {
  const actor = await loadCurrentPrincipal(options.actorId)
  if (!actor || inactiveAccountMessage(actor) || actor.mustChangePassword || actor.role !== role
    || actor.tokenVersion !== version) throw denied()
  const episode = await requireMathSupportExportAuthority(actor, options.episodeId)
  if (episode.schoolId !== options.schoolId || episode.snapshotHash !== options.snapshotHash) throw denied()
  return { actor, episode }
}

export const mathSupportExportCsv = (header: readonly string[], rows: readonly (readonly unknown[])[]) =>
  '\uFEFF' + [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
const episodeColumns = ['episode_id', 'revision', 'status', 'band', 'form', 'kit_version', 'snapshot_at']
const sourceColumns = ['episode_id', 'respondent_purpose', 'assignment_status', 'slot_key', 'tool_id', 'material_band', 'coverage_status']
export const mathSupportScoreColumns = ['pseudonymous_subject_id', 'episode_id', 'respondent_purpose', 'respondent_pseudonym',
  'tool_key', 'C', 'E', 'S', 'P', 'R', 'band', 'form', 'metric_key', 'value', 'unit', 'valid_n', 'planned_n',
  'quality', 'missing_reason', 'source_final_id', 'computed_at']
const actionColumns = ['episode_id', 'owner_role', 'status', 'revision']

export function buildMathSupportStatusZip(options: MathSupportStatusExportOptions) {
  const input = mathSupportStatusExportOptionsSchema.parse(options)
  const sources = input.assignments.flatMap(row => row.coverage.length
    ? row.coverage.map(slot => [input.episodeId, row.role, row.status, slot.slotKey, slot.toolId, slot.materialBand, slot.status])
    : [[input.episodeId, row.role, row.status, '', '', '', '']])
  const actionRows = input.actions.map(row => [input.episodeId, row.ownerRole, row.status, row.revision])
  const episodeRows = [[input.episodeId, input.revision, input.status, input.band, input.form, input.kitVersion, input.createdAt]]
  const tables = [
    { name: 'episodes.csv', columns: episodeColumns, rows: episodeRows },
    { name: 'source_index.csv', columns: sourceColumns, rows: sources },
    { name: 'scores.csv', columns: mathSupportScoreColumns, rows: [] },
    { name: 'actions.csv', columns: actionColumns, rows: actionRows },
  ]
  tables.forEach(table => assertExportLimits({ records: table.rows.length, fields: table.columns.length }))
  const entries = tables.map(table => ({ name: table.name, data: mathSupportExportCsv(table.columns, table.rows) }))
  entries.push({ name: 'README.txt', data: '数学学习支持实施记录。\n此份导出仅包括档案、材料和任务进度。\nscores.csv 保留表头，分数与原始答案需要单独的研究和来源授权。\n' },
    { name: 'codebook.json', data: JSON.stringify({ schemaVersion: 1, profile: input.profile,
      tables: Object.fromEntries(tables.map(table => [table.name, { columns: table.columns, rowCount: table.rows.length }])),
      missingValues: '空值表示字段无对应记录。' }, null, 2) + '\n' })
  const meta = {
    schemaVersion: 1, profile: input.profile, snapshotAt: input.createdAt, sourceScope: input.sourceScope,
    files: entries.map(entry => ({ name: entry.name, bytes: Buffer.byteLength(entry.data, 'utf8'),
      sha256: createHash('sha256').update(entry.data, 'utf8').digest('hex') })),
  }
  entries.push({ name: 'manifest.json', data: JSON.stringify(meta, null, 2) + '\n' })
  const bytes = buildZipStore(entries)
  assertExportLimits({ bytes: bytes.length })
  return { bytes, recordCount: episodeRows.length, columnCount: episodeColumns.length }
}

export async function writeMathSupportExportZip(episodeId: string, batchId: string, generation: number, bytes: Buffer) {
  const path = validateStorageKey('math_support_' + episodeId.slice(0, 8) + '_' + batchId + '__generation_' + generation + '.zip')
    + '.tmp-' + randomUUID()
  await fs.mkdir(exportRoot(), { recursive: true })
  try {
    await fs.writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    return path
  } catch (error) {
    await fs.rm(path, { force: true }).catch(() => undefined)
    throw error
  }
}

export async function saveMathSupportStatusExport(options: MathSupportStatusExportOptions, batchId: string, generation: number) {
  return writeMathSupportExportZip(options.episodeId, batchId, generation, buildMathSupportStatusZip(options).bytes)
}
