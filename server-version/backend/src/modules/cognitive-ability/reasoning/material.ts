import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { BoundedArtifactCache } from '../../assessment-runtime/bounded-artifact-cache'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { bindReasoningForm, compileReasoningBank } from './form'
import { type ReasoningItem } from './items'

export const controlledReasoningIdentities = {
  T01: { testType: 'ecab_conceptabstraction', name: '概念概括', construct: '09.03' },
  T02: { testType: 'ecab_expressivevocabulary', name: '表达性词汇', construct: '09.03' },
  T03: { testType: 'ecab_factrecall', name: '一般事实知识', construct: '06.03' },
  T04: { testType: 'ecab_practicalreasoning', name: '实际情境解释', construct: '08.04' },
  T05: { testType: 'ecab_patternconstruction', name: '空间构造', construct: '02.02' },
  T06: { testType: 'ecab_visualassembly', name: '视觉组合', construct: '02.02' },
  T08: { testType: 'ecab_figuralbalance', name: '图形平衡', construct: '11.05' },
  T09: { testType: 'ecab_figuralconcept', name: '图形概念归类', construct: '08.03' },
  T10: { testType: 'ecab_oralarithmetic', name: '听觉心算', construct: '11.04' },
  T11: { testType: 'ecab_setrelations', name: '集合关系推理', construct: '08.02' },
} as const
export type ControlledReasoningTask = keyof typeof controlledReasoningIdentities
export const reasoningControlledVersion = '1.0.0'

export function resolveControlledReasoningTask(testType: string, engineVersion: string, scoringVersion: string) {
  if (engineVersion !== reasoningControlledVersion || scoringVersion !== reasoningControlledVersion) return undefined
  return (Object.keys(controlledReasoningIdentities) as ControlledReasoningTask[])
    .find(task => controlledReasoningIdentities[task].testType === testType)
}

const id = z.string().min(1).max(128)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const maximumBytes = 8 * 1024 * 1024
const maxAssetBytes = 2 * 1024 * 1024
export const controlledReasoningConfigSchema = z.object({
  materialSha256: digest,
  formSha256: digest,
  plannedCount: z.number().int().min(1).max(30),
  report: z.object({ reportVersion: z.literal(reasoningControlledVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type ControlledReasoningConfig = z.infer<typeof controlledReasoningConfigSchema>

const assetSchema = z.object({
  id,
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'audio/wav', 'audio/mpeg', 'audio/ogg']),
  bytes: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(Math.ceil(maxAssetBytes / 3) * 4),
  sha256: digest,
  durationMs: z.number().int().min(1).max(120_000).optional(),
}).strict()
const archiveSchema = z.object({
  schemaVersion: z.literal(1),
  formalItemIds: z.array(id).min(1).max(30),
  practiceItemIds: z.array(id).min(2).max(6),
  entries: z.array(z.unknown()).min(1).max(36),
  assets: z.array(assetSchema).max(300),
}).strict()

type Archive = z.infer<typeof archiveSchema>
export type ControlledReasoningMaterial = {
  config: ControlledReasoningConfig
  bank: ReturnType<typeof compileReasoningBank>
  formalItemIds: readonly string[]
  practiceItemIds: readonly string[]
  assets: Readonly<Record<string, { src: string; durationMs?: number }>>
}
const cache = new BoundedArtifactCache<ControlledReasoningMaterial>(32, 48 * 1024 * 1024)
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
const unavailable = () => new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
const hash = (value: Buffer) => createHash('sha256').update(value).digest('hex')

function archiveBytes(path: string, sha256: string) {
  let fd: number | undefined
  try {
    fd = openSync(path, 'r')
    const facts = fstatSync(fd)
    if (!facts.isFile() || facts.size < 1 || facts.size > maximumBytes) throw unavailable()
    const buffer = Buffer.alloc(facts.size)
    let offset = 0
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, offset)
      if (!count) throw mismatch()
      offset += count
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, offset) || hash(buffer) !== sha256) throw mismatch()
    return buffer
  } catch (error) {
    if (error instanceof StudentDevelopmentProtocolError) throw error
    throw unavailable()
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function assetIds(item: ReasoningItem): string[] {
  switch (item.taskId) {
    case 'T02':
    case 'T04':
      return item.imageAssetId ? [item.imageAssetId] : []
    case 'T05':
      return [item.targetAssetId, ...item.tiles.map(tile => tile.assetId)]
    case 'T07':
      return [item.matrixAssetId, ...item.options.map(option => option.assetId)]
    case 'T09':
      return item.rows.flatMap(row => row.map(option => option.assetId))
    case 'T10':
      return [item.audioAssetId]
    default: return []
  }
}

// Read the duration from the duration-bearing RIFF chunks, including padded and noncanonical layouts.
function waveDurationMs(bytes: Buffer): number | undefined {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF'
    || bytes.readUInt32LE(4) + 8 !== bytes.length || bytes.toString('ascii', 8, 12) !== 'WAVE') return undefined
  let byteRate = 0
  let dataLength = 0
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const tag = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    if (start + length > bytes.length) return undefined
    if (tag === 'fmt ' && length >= 16) {
      const format = bytes.readUInt16LE(start)
      const sampleRate = bytes.readUInt32LE(start + 4)
      const blockAlign = bytes.readUInt16LE(start + 12)
      const rate = bytes.readUInt32LE(start + 8)
      if (byteRate || (format !== 1 && format !== 3) || !sampleRate || !blockAlign || rate !== sampleRate * blockAlign)
        return undefined
      byteRate = rate
    }
    if (tag === 'data') dataLength += length
    offset = start + length + (length % 2)
  }
  const duration = Math.ceil(dataLength * 1000 / byteRate)
  return duration > 0 && duration <= 120_000 ? duration : undefined
}

function indexAssets(archive: Archive, bank: ControlledReasoningMaterial['bank']) {
  const assets = new Map(archive.assets.map(asset => [asset.id, asset]))
  if (assets.size !== archive.assets.length) throw mismatch()
  for (const { item } of bank.entries) {
    if (assetIds(item).some(id => !assets.get(id)?.mimeType.startsWith(item.taskId === 'T10' ? 'audio/' : 'image/')))
      throw mismatch()
  }
  return Object.fromEntries(archive.assets.map(asset => {
    const buffer = Buffer.from(asset.bytes, 'base64')
    if (!buffer.length || buffer.length > maxAssetBytes || buffer.toString('base64') !== asset.bytes || hash(buffer) !== asset.sha256)
      throw mismatch()
    const durationMs = asset.mimeType === 'audio/wav' ? waveDurationMs(buffer) : asset.durationMs
    if ((asset.durationMs !== undefined && !asset.mimeType.startsWith('audio/'))
      || (asset.mimeType === 'audio/wav' && (durationMs === undefined
        || (asset.durationMs !== undefined && asset.durationMs !== durationMs)))) throw mismatch()
    return [asset.id, {
      src: 'data:' + asset.mimeType + ';base64,' + asset.bytes, ...(durationMs !== undefined && { durationMs }),
    }]
  }))
}

export function loadControlledReasoningMaterial(task: ControlledReasoningTask, input: unknown): ControlledReasoningMaterial {
  const config = controlledReasoningConfigSchema.parse(input)
  const directory = process.env.COGNITIVE_ABILITY_PRIVATE_REASONING_DIR
  if (!directory) throw unavailable()
  const cacheKey = canonicalHash([directory, task, config])
  const existing = cache.get(cacheKey)
  if (existing) return existing
  const bytes = archiveBytes(join(directory, config.materialSha256 + '.json'), config.materialSha256)
  const archive = archiveSchema.parse(JSON.parse(bytes.toString('utf8')))
  const bank = compileReasoningBank(archive.entries)
  const { formalItemIds, practiceItemIds } = archive
  const ids = [...formalItemIds, ...practiceItemIds]
  const entries = new Map(bank.entries.map(entry => [entry.item.itemId, entry]))
  if (formalItemIds.length !== config.plannedCount || ids.length !== entries.size || new Set(ids).size !== ids.length
    || formalItemIds.some(id => entries.get(id)?.use !== 'FORMAL') || practiceItemIds.some(id => entries.get(id)?.use !== 'PRACTICE')
    || bank.entries.some(entry => entry.item.taskId !== task)) throw mismatch()
  const material = retainImmutableCanonicalValue({ config, bank, formalItemIds, practiceItemIds, assets: indexAssets(archive, bank) })
  cache.set(cacheKey, material, bytes.length * 3)
  return material
}

export function controlledReasoningForm(task: ControlledReasoningTask, material: ControlledReasoningMaterial, binding: FrozenCognitiveAbilityBinding) {
  if (binding.taskId !== task || binding.assignedConfigIdentity.testType !== controlledReasoningIdentities[task].testType
    || binding.assignedConfigIdentity.engineVersion !== reasoningControlledVersion
    || binding.assignedConfigIdentity.scoringVersion !== reasoningControlledVersion
    || material.config.formSha256 !== binding.formVersion.sha256
    || canonicalHash(material.formalItemIds) !== canonicalHash(binding.permutation.map(index => binding.itemIds[index]))
    || canonicalHash(material.practiceItemIds) !== canonicalHash(binding.practiceItemIds)) throw mismatch()
  const form = bindReasoningForm(binding, material.bank)
  const items = new Map(material.bank.entries.map(({ item }) => [item.itemId, item]))
  function activeAssets(itemId: string) {
    const item = items.get(itemId)
    if (!item) throw mismatch()
    return Object.fromEntries([...new Set(assetIds(item))].map(id => [id, { src: material.assets[id].src }]))
  }
  function audioDuration(itemId: string) {
    const item = items.get(itemId)
    if (!item || item.taskId !== 'T10') throw mismatch()
    const durationMs = material.assets[item.audioAssetId]?.durationMs
    if (durationMs === undefined) throw unavailable()
    return durationMs
  }
  return { ...form, items, activeAssets, audioDuration }
}
