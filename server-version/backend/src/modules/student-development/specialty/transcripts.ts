import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { dynamicState } from './dynamic-steps'
import type { DynamicConfig, ScienceConfig, SpecialtyConfig } from './identity'
import type { SpecialtyBank } from './materials'
import { freezeDynamicPlan, freezeSciencePlan, initialVisitEvidence } from './objective-plans'
import { scoreDynamic, scoreScience } from './objective-scoring'
import { scienceState } from './science-steps'
import { freezeWorkPlan } from './work-plans'
import { bindWorkArtifact } from './work-scoring'
import { workState } from './work-steps'

type WorkConfig = Extract<SpecialtyConfig, { task: 'G05' | 'G07' }>
const mismatch = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export const dynamicTranscript = z.object({
  kind: z.literal('STUDENT_DEVELOPMENT_DYNAMIC_V1'),
  caseBinding: z.string().regex(/^[a-f0-9]{64}$/),
  prior: initialVisitEvidence.nullable(),
  state: dynamicState,
}).strict()
export type DynamicTranscript = z.infer<typeof dynamicTranscript>

export function scoreDynamicTranscript(bank: SpecialtyBank, config: DynamicConfig, seed: string, transcript: DynamicTranscript) {
  const { caseBinding, prior, state } = transcript
  if (state.phase !== 'finished' || !state.endReason) return mismatch()
  const plan = freezeDynamicPlan(bank, config, { seed, caseBinding, admissionMs: state.startsAt }, prior ?? undefined)
  if (state.planHash !== plan.planHash) return mismatch()
  return scoreDynamic(bank, plan, state.records, state.guided)
}

export const scienceTranscript = z.object({
  kind: z.literal('STUDENT_DEVELOPMENT_SCIENCE_V1'), state: scienceState,
}).strict()

export function scoreScienceTranscript(bank: SpecialtyBank, config: ScienceConfig, seed: string, transcript: z.infer<typeof scienceTranscript>) {
  const plan = freezeSciencePlan(bank, config, seed)
  if (transcript.state.phase !== 'finished' || !transcript.state.endReason || transcript.state.planHash !== plan.planHash) return mismatch()
  return scoreScience(bank, plan, transcript.state.records)
}

export const workTranscript = z.object({
  kind: z.literal('STUDENT_DEVELOPMENT_WORK_V1'), task: z.enum(['G05', 'G07']), state: workState,
}).strict()
export type WorkTranscript = z.infer<typeof workTranscript>

export function prepareWorkReview(bank: SpecialtyBank, config: WorkConfig, seed: string, transcript: WorkTranscript) {
  const plan = freezeWorkPlan(bank, config, seed)
  const { state } = transcript
  if (config.task !== transcript.task || state.phase !== 'finished' || !state.endReason || state.planHash !== plan.planHash
    || state.records.length > plan.items.length) return mismatch()
  const artifacts = state.records.flatMap((record, index) => {
    if (record.itemId !== plan.items[index].itemId || Boolean(record.response) === Boolean(record.missing)) return mismatch()
    if (!record.response) return []
    if (record.elapsedMs >= plan.items[index].timeMs) return mismatch()
    const item = bank[config.task].find(candidate => candidate.id === record.itemId)
    if (!item) return mismatch()
    return [{ ...bindWorkArtifact(item, record.response), stage: item.stage }]
  })
  return { artifacts, planned: plan.items.length, presented: state.records.length }
}
