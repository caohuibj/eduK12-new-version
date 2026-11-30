import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { seededRandom, shuffleInPlace } from '../../cognitive/randomization-primitives'
import { developmentBand } from '../plans'
import { readFrozenStudentBank, StudentDevelopmentProtocolError } from '../private-bank'
import type { EmotionConfig } from './identity'

export const emotionChoice = z.enum(['A', 'B', 'C', 'D'])
export const emotionDomains = ['cause', 'mixed', 'uncertainty', 'perspective', 'change'] as const
export type EmotionDomain = typeof emotionDomains[number]
const text = z.string().min(1).max(1000)
const item = z.object({
  task: z.literal('H01'), id: z.string().min(1).max(80),
  band: developmentBand, form: z.enum(['A', 'B']), stage: z.enum(['FORMAL', 'PRACTICE']),
  domain: z.enum(emotionDomains), stem: text, stimulus: z.object({ scene: text }).strict(),
  options: z.array(z.object({ id: emotionChoice, value: text }).strict()).length(4), key: emotionChoice,
}).strict()
const archive = z.object({ schemaVersion: z.literal(1), banks: z.object({ H01: z.array(item).length(84) }) })
export type EmotionItem = z.infer<typeof item>
export type EmotionBank = readonly EmotionItem[]
const mismatch = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export function loadEmotionBank(path: string): EmotionBank {
  const parsed = archive.safeParse(readFrozenStudentBank(path))
  if (!parsed.success) return mismatch()
  const bank = parsed.data.banks.H01
  const seen = new Set<string>()
  for (const row of bank) {
    const prefix = [row.task, row.form, row.band, row.stage].join('-') + '-'
    if (seen.has(row.id) || !row.id.startsWith(prefix) || !/^\d{3}$/.test(row.id.slice(prefix.length))
      || !row.options.some(option => option.id === row.key)
      || new Set(row.options.map(option => option.id)).size !== 4
      || new Set(row.options.map(option => option.value)).size !== 4) return mismatch()
    seen.add(row.id)
  }
  return retainImmutableCanonicalValue(bank)
}

let bound: { path: string; bank: EmotionBank } | undefined
export function boundEmotionBank() {
  const path = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
  if (!path) throw new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
  if (bound?.path !== path) bound = { path, bank: loadEmotionBank(path) }
  return bound.bank
}
export function projectEmotionItem(row: EmotionItem) {
  const { id, stem, stimulus, options, stage } = row
  return { id, question: stem, scene: stimulus.scene, options, stage }
}
export function freezeEmotionPlan(bank: EmotionBank, config: EmotionConfig, seed: string) {
  if (!seed) return mismatch()
  const scoped = bank.filter(row => row.band === config.band && row.form === config.form)
  const practice = scoped.filter(row => row.stage === 'PRACTICE').map(row => row.id).sort()
  const formal = scoped.filter(row => row.stage === 'FORMAL').sort((a, b) => a.id.localeCompare(b.id, 'en'))
  if (practice.length !== 2 || formal.length !== 12) return mismatch()
  const ordered = shuffleInPlace(formal, seededRandom(seed, 'H01/form-order')).map(({ id, domain }) => ({ id, domain }))
  const plan = { config, seed, practice, formal: ordered, itemMs: 60_000, maxMs: 12 * 60_000 }
  return retainImmutableCanonicalValue({ ...plan, planHash: canonicalHash(plan) })
}
export type EmotionPlan = ReturnType<typeof freezeEmotionPlan>
