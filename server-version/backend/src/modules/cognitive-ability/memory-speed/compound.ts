import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import {
  advanceControlledMemorySpeedState, controlledMemorySpeedCheckpointStateSchema,
  type ControlledMemorySpeedCommand,
} from './checkpoint'
import { scoreMemorySpeed } from './index'
import { memorySpeedEvidenceSubjects, type MemorySpeedForm } from './materials'

const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
const children = ['A1', 'A2', 'A3', 'A4']
export type ChildAuditoryDigitForm = Readonly<{ forward: MemorySpeedForm; backward: MemorySpeedForm; formHash: string }>

export function compileChildAuditoryDigitForm(forward: MemorySpeedForm, backward: MemorySpeedForm): ChildAuditoryDigitForm {
  const left = forward.protocol
  const right = backward.protocol
  const ids = [...forward.practice, ...forward.items, ...backward.practice, ...backward.items]
  const audio = memorySpeedEvidenceSubjects(forward).audio
  if (left.taskId !== 'T12' || right.taskId !== 'T13' || !children.includes(left.ageBand) || left.ageBand !== right.ageBand
    || left.mode !== right.mode || left.deviceProfile !== right.deviceProfile
    || left.scoringVersion !== right.scoringVersion || left.protocolVersion !== right.protocolVersion
    || forward.bankVersion !== backward.bankVersion || forward.formVersion !== backward.formVersion
    || audio === null || audio !== memorySpeedEvidenceSubjects(backward).audio
    || new Set(ids.map(item => item.itemId)).size !== ids.length
    || new Set(ids.map(item => item.stimulusHash)).size !== ids.length) throw mismatch()
  return Object.freeze({ forward, backward, formHash: canonicalHash(['ECAB-T12-T13-V1', forward.formHash, backward.formHash]) })
}

const endReason = controlledMemorySpeedCheckpointStateSchema.shape.endReason
export const childAuditoryCheckpointSchema = z.object({
  phase: z.enum(['active', 'finished']),
  startsAt: z.number().int().nonnegative().safe(),
  lastAt: z.number().int().nonnegative().safe(),
  endReason,
  sessionPart: z.enum(['forward', 'backward']),
  forward: controlledMemorySpeedCheckpointStateSchema,
  backward: controlledMemorySpeedCheckpointStateSchema.nullable(),
}).strict()
export type ChildAuditoryCheckpoint = z.infer<typeof childAuditoryCheckpointSchema>

function validatePath(state: ChildAuditoryCheckpoint) {
  return state.startsAt === state.forward.startsAt
    && (state.sessionPart === 'forward' ? state.backward === null : state.forward.endReason === 'COMPLETED'
      && state.backward !== null && state.backward.startsAt === state.forward.lastAt)
    && state.lastAt === (state.backward ?? state.forward).lastAt
    && (state.phase === 'finished'
      ? state.endReason !== null && state.endReason === (state.backward ?? state.forward).endReason
      : state.endReason === null && (state.backward ?? state.forward).phase !== 'finished')
}

export function advanceChildAuditoryDigitState(
  forms: ChildAuditoryDigitForm,
  previous: ChildAuditoryCheckpoint | undefined,
  action: ControlledMemorySpeedCommand,
  now: number,
) {
  if (previous && (!validatePath(previous) || previous.phase === 'finished' || now < previous.lastAt)) throw deviation()
  const part = previous?.sessionPart ?? 'forward'
  const current = advanceControlledMemorySpeedState(forms[part], previous?.[part] ?? undefined, action, now)
  if (part === 'forward' && current.state.endReason === 'COMPLETED') {
    const next = advanceControlledMemorySpeedState(forms.backward, undefined, { type: 'start' }, now)
    return {
      state: { phase: 'active', startsAt: current.state.startsAt, lastAt: now, endReason: null,
        sessionPart: 'backward', forward: current.state, backward: next.state } satisfies ChildAuditoryCheckpoint,
      view: { ...next.view, taskId: 'T13' as const, sectionChanged: true },
    }
  }
  return {
    state: {
      phase: current.state.phase === 'finished' ? 'finished' : 'active',
      startsAt: previous?.startsAt ?? now, lastAt: now, endReason: current.state.endReason, sessionPart: part,
      forward: part === 'forward' ? current.state : previous!.forward,
      backward: part === 'backward' ? current.state : null,
    } satisfies ChildAuditoryCheckpoint,
    view: { ...current.view, taskId: part === 'forward' ? 'T12' as const : 'T13' as const, sectionChanged: false },
  }
}

/** One slot and FINAL fact carries two descriptive subscales, with no raw-score averaging. */
export function scoreChildAuditoryDigitTranscript(forms: ChildAuditoryDigitForm, input: unknown) {
  const state = childAuditoryCheckpointSchema.parse(input)
  if (state.phase !== 'finished' || !validatePath(state)) throw mismatch()
  return {
    forward: scoreMemorySpeed({ form: forms.forward, observations: state.forward.observations }),
    backward: scoreMemorySpeed({ form: forms.backward, observations: state.backward?.observations ?? [] }),
  }
}
