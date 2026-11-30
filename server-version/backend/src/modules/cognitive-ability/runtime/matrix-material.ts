import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { BoundedArtifactCache } from '../../assessment-runtime/bounded-artifact-cache'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import { cognitiveAbilityVersionRefSchema, type CognitiveAbilityVersionRef, type FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { assertMatrixFormIntegrity, type MatrixFixedForm } from '../matrix/forms'
import { validateMatrixCandidateGeometry } from '../matrix/runtime'
import type { MatrixCandidate } from '../matrix/generator'

export const matrixControlledIdentities = {
  T07: { testType: 'ecab_matrix', name: '矩阵规则推理', mode: 'choice' },
  R01: { testType: 'enmr_choice', name: '图形矩阵选择', mode: 'choice' },
  R02: { testType: 'enmr_construction', name: '构造式图形矩阵', mode: 'construction' },
} as const
export type ControlledMatrixTask = keyof typeof matrixControlledIdentities
export const matrixControlledVersion = '1.0.0'

export function resolveControlledMatrixTask(testType: string, engineVersion: string, scoringVersion: string) {
  if (engineVersion !== matrixControlledVersion || scoringVersion !== matrixControlledVersion) return undefined
  return (Object.keys(matrixControlledIdentities) as ControlledMatrixTask[])
    .find(task => matrixControlledIdentities[task].testType === testType)
}

const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const controlledMatrixConfigSchema = z.object({
  materialSha256: digest,
  originalFormHash: digest,
  plannedCount: z.number().int().min(8).max(30),
  report: z.object({ reportVersion: z.literal(matrixControlledVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type ControlledMatrixConfig = z.infer<typeof controlledMatrixConfigSchema>
export type ControlledMatrixMaterial = {
  form: MatrixFixedForm
  bankVersion: CognitiveAbilityVersionRef
  items: ReadonlyMap<string, MatrixCandidate>
}

const maxBytes = 2 * 1024 * 1024
const cache = new BoundedArtifactCache<ControlledMatrixMaterial>(32, 24 * 1024 * 1024)
function unavailable(): never { throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE') }
function mismatch(): never { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

function readExactMatrixArchive(path: string, sha256: string) {
  let descriptor: number | undefined
  try {
    descriptor = openSync(path, 'r')
    const stats = fstatSync(descriptor)
    if (!stats.isFile() || stats.size < 1 || stats.size > maxBytes) return unavailable()
    const bytes = Buffer.alloc(stats.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(descriptor, bytes, offset, bytes.length - offset, offset)
      if (!count) return mismatch()
      offset += count
    }
    if (readSync(descriptor, Buffer.alloc(1), 0, 1, offset)
      || createHash('sha256').update(bytes).digest('hex') !== sha256) return mismatch()
    return bytes
  } catch (cause) {
    if (cause instanceof StudentDevelopmentProtocolError) throw cause
    return unavailable()
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

export function loadControlledMatrixMaterial(task: ControlledMatrixTask, rawConfig: unknown): ControlledMatrixMaterial {
  const config = controlledMatrixConfigSchema.parse(rawConfig)
  const directory = process.env.COGNITIVE_ABILITY_PRIVATE_MATRIX_DIR
  if (!directory) return unavailable()
  const cacheKey = canonicalHash([directory, task, config])
  const cached = cache.get(cacheKey)
  if (cached) return cached
  // The file name is a verified digest, never a path from an author or participant.
  const bytes = readExactMatrixArchive(join(directory, config.materialSha256 + '.json'), config.materialSha256)
  let archive: { schemaVersion: number; form: MatrixFixedForm; items: MatrixCandidate[]; bankVersion: unknown }
  try { archive = JSON.parse(bytes.toString('utf8')) } catch { return mismatch() }
  if (!archive || typeof archive !== 'object') return mismatch()
  const { form, items, schemaVersion } = archive as {
    schemaVersion: number; form: MatrixFixedForm; items: MatrixCandidate[]
  }
  const expectedKind = task === 'T07' ? 'T07_FIXED' : task === 'R02' ? 'ENMR_CONSTRUCTION' : 'ENMR_FIXED'
  const bankVersion = cognitiveAbilityVersionRefSchema.safeParse(archive.bankVersion)
  if (schemaVersion !== 1 || !bankVersion.success || !form || !Array.isArray(form.orderedItemIds)
    || !Array.isArray(items) || items.length > 40 || bankVersion.data.key !== form.bankVersion
    || form.formHash !== config.originalFormHash || form.orderedItemIds.length !== config.plannedCount
    || (form.kind !== expectedKind && !(task === 'R01' && form.kind === 'ENMR_HIGH_RANGE'))
    || form.eligibility?.mode !== matrixControlledIdentities[task].mode || form.eligibility.use !== 'REVIEWED_PILOT') return mismatch()
  try {
    assertMatrixFormIntegrity(form, items)
    for (const item of items) validateMatrixCandidateGeometry(item)
  } catch {
    return mismatch()
  }
  const material = { form, bankVersion: bankVersion.data, items: new Map(items.map(item => [item.itemId, item])) }
  cache.set(cacheKey, material, bytes.length * 6)
  return material
}

export function assertMatrixSessionBinding(
  task: ControlledMatrixTask, material: ControlledMatrixMaterial, binding: FrozenCognitiveAbilityBinding,
) {
  const { form } = material
  const orderedIds = binding.permutation.map(index => binding.itemIds[index])
  const options = Object.fromEntries(binding.optionsPermutation.map(row =>
    [row.itemId, row.permutation.map(index => row.optionIds[index])]))
  const frozenOptions = Object.fromEntries(Object.entries(form.optionsPermutation).filter(([, ids]) => ids.length))
  if (binding.taskId !== task || canonicalHash(binding.bankVersion) !== canonicalHash(material.bankVersion)
    || binding.formVersion.key !== form.formId
    || (form.eligibility.researchOnly && binding.assignedConfigIdentity.profile !== 'research')
    || (form.eligibility.band !== null && binding.ageBand !== form.eligibility.band)
    || (form.eligibility.proctorRequired && binding.assessorMode !== 'EXAMINER')
    || canonicalHash(orderedIds) !== canonicalHash(form.orderedItemIds)
    || canonicalHash(binding.practiceItemIds) !== canonicalHash(form.practiceItemIds)
    || canonicalHash(options) !== canonicalHash(frozenOptions)) return mismatch()
}
