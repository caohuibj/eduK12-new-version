import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'

const text = z.string().min(1)
const anchors = z.object({ '0': text, '1': text, '2': text, '3': text }).strict()
const dimension = z.object({ dimensionId: text, label: text, anchors })
const base = z.object({ itemId: text, stem: text, stimulus: text, targetSeconds: z.number().int().positive() })
const interview = base.extend({ type: z.literal('INTERVIEW'), moduleId: z.literal('A-INTERVIEW'), standardProbes: z.array(text).length(3),
  interviewerNote: text, evidenceChecklist: z.array(text).min(1), rubric: z.array(dimension).length(3), maxScore: z.literal(9) })
const micro = base.extend({ type: z.literal('MICROTEACH'), moduleId: z.literal('A-MICROTEACH'), learnerScript: z.array(z.object({ at: text, say: text })).length(3),
  learnerRules: text, standardFeedback: text, evidenceCollection: text, rubric: z.array(dimension).length(4), maxScore: z.literal(12) })
const opportunityStatuses = z.tuple([z.literal('OBSERVABLE'), z.literal('NOT_OBSERVABLE'), z.literal('INSUFFICIENT_EVIDENCE')])
const observation = base.extend({ type: z.literal('OBSERVATION_RUBRIC'), moduleId: z.literal('C-PRACTICE'), fields: z.array(text).nonempty(),
  opportunityStatuses, rubric: z.array(z.object({ dimensionId: text, title: text, anchors, maxScore: z.literal(3) })).length(4) })
const sourceTypes = ['INTERVIEW_LOG', 'MICROTEACH_LOG', 'PRACTICE_SELF', 'PRACTICE_MENTOR', 'PRACTICE_OBSERVER'] as const
type Source = typeof sourceTypes[number]
const slotSchema = z.object({ studyId: text, teacherAttemptId: text, attemptEpoch: z.number().int().positive(), subjectId: text, subjectUserId: text,
  itemId: text, sourceType: z.enum(sourceTypes), observationUnitId: z.uuid(), contentHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
type Slot = z.infer<typeof slotSchema>
const grantSchema = slotSchema.extend({ actorId: text, role: z.enum(['PARTICIPANT','INTERVIEW_HOST','OBSERVATION_AUTHOR','RATER']),
  coachGrantId: text.optional() }).strict()
const observationSource = new Map<string, Source>([['C-PRACTICE-SELF','PRACTICE_SELF'], ['C-PRACTICE-MENTOR','PRACTICE_MENTOR'], ['C-PRACTICE-OBSERVER','PRACTICE_OBSERVER']])
const interviewFields = ['answerEvidence', 'probeEvidence', 'administrationNotes']
const microFields = ['preparationEvidence', 'teachingObservation', 'learnerScriptResponses', 'revisionEvidence']

export function compileHumanMaterial(raw: unknown, bankHash: string) {
  const item = z.discriminatedUnion('type',[interview, micro, observation]).parse(raw)
  let sourceType: Source | undefined
  if (item.type === 'INTERVIEW' && /^A-I0[1-6]$/.test(item.itemId)) sourceType = 'INTERVIEW_LOG'
  if (item.type === 'MICROTEACH' && item.itemId === 'A-T01') sourceType = 'MICROTEACH_LOG'
  if (item.type === 'OBSERVATION_RUBRIC') sourceType = observationSource.get(item.itemId)
  if (!sourceType || new Set(item.rubric.map(d => d.dimensionId)).size !== item.rubric.length) throw new Error('Invalid human evidence source or rubric')
  const contentHash = canonicalHash({ bankHash, item })
  const common = { itemId: item.itemId, moduleId: item.moduleId, stem: item.stem, stimulus: item.stimulus, targetSeconds: item.targetSeconds }
  const rubric = item.rubric.map(d => ({ dimensionId: d.dimensionId, label: 'label' in d ? d.label : d.title, anchors: d.anchors }))
  // All three inputs are server-owned: active subject/session, requested frozen slot and current assignment.
  function project(actorId: string, requested: Slot, activeGrant: z.infer<typeof grantSchema>) {
    const slot = slotSchema.parse(requested), { actorId: assignee, role, coachGrantId, ...allowed } = grantSchema.parse(activeGrant)
    if (actorId !== assignee || slot.itemId !== item.itemId || slot.sourceType !== sourceType || slot.contentHash !== contentHash ||
        canonicalHash(slot) !== canonicalHash(allowed)) throw new Error('Human material unavailable')
    if (role === 'RATER' && actorId !== slot.subjectUserId && sourceType !== 'PRACTICE_SELF' && sourceType !== 'PRACTICE_MENTOR') {
      return structuredClone({ ...common, rubric })
    }
    if (item.type === 'INTERVIEW' && role === 'INTERVIEW_HOST' && actorId !== slot.subjectUserId) {
      return structuredClone({ ...common, standardProbes: item.standardProbes, interviewerNote: item.interviewerNote,
        evidenceChecklist: item.evidenceChecklist, fields: interviewFields, fieldMaxLength: 2000 })
    }
    if (item.type === 'MICROTEACH' && role === 'INTERVIEW_HOST' && actorId !== slot.subjectUserId) {
      return structuredClone({ ...common, learnerScript: item.learnerScript, learnerRules: item.learnerRules, standardFeedback: item.standardFeedback,
        evidenceCollection: item.evidenceCollection, minutes: { preparation: 12, teaching: 8, revision: 5 }, fields: microFields, fieldMaxLength: 2000 })
    }
    if (item.type === 'OBSERVATION_RUBRIC') {
      const self = sourceType === 'PRACTICE_SELF' && role === 'PARTICIPANT' && actorId === slot.subjectUserId
      const external = role === 'OBSERVATION_AUTHOR' && actorId !== slot.subjectUserId &&
        (sourceType === 'PRACTICE_OBSERVER' || (sourceType === 'PRACTICE_MENTOR' && Boolean(coachGrantId)))
      if (self || external) return structuredClone({ ...common, fields: item.fields, fieldMaxLength: 2000,
        opportunityStatuses: item.opportunityStatuses, rubric })
    }
    throw new Error('Human material unavailable')
  }
  return { kind: 'HUMAN_EVIDENCE' as const, itemId: item.itemId, moduleId: item.moduleId, sourceType, contentHash, project }
}
