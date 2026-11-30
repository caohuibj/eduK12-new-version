import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'

const text = z.string().trim().min(1)
const rubric = z.array(z.object({ dimensionId: text, anchors: z.object({ '0': text, '1': text, '2': text, '3': text }).strict() })).nonempty()
const openTypes = new Set(['OPEN_TEXT','INTERVIEW','MICROTEACH','FRAME_SEQUENCE_OPEN','CREATE_REVISE_OPEN','EXPLANATION_OPEN',
  'CONSTRUCTED_RESPONSE','MULTISTAGE_CONSTRUCTED_RESPONSE','OBSERVATION_RUBRIC'])
const choices = z.array(z.object({ optionId: text, anchorRationale: text.optional(), feedback: text.optional() })).length(4)
const feedback = z.object({ correct: text, incorrect: text })
export function verifyAuthoredScoringMaterial(item: { type: string; itemId: string; [k: string]: unknown }) {
  if (openTypes.has(item.type)) {
    const dimensions = rubric.parse(item.rubric)
    if (new Set(dimensions.map(d => d.dimensionId)).size !== dimensions.length) throw new Error('Duplicate rubric dimension: ' + item.itemId)
  } else if (item.type === 'SINGLE_CHOICE' || item.type === 'SINGLE_CHOICE_BINARY') {
    if (!choices.parse(item.options).every(o => o.feedback)) feedback.parse(item.feedback)
  } else if (['SJT_SINGLE','SJT_SINGLE_CHOICE','SINGLE_CHOICE_PARTIAL'].includes(item.type)) {
    if (!choices.parse(item.options).every(o => o.feedback || o.anchorRationale)) throw new Error('Missing judgment option explanation: ' + item.itemId)
  }
}

export function bindTeacherModules(bank: { contentVersion: string; scoringVersion: string; reportVersion: string;
  modules: { moduleId: string; itemIds: string[] }[] }, bankHash: string, participant: string[], human: string[]) {
  const online = new Set(participant), evidence = new Set(human)
  if (online.size !== participant.length || online.size + evidence.size !== bank.modules.length) throw new Error('Invalid teacher module registrations')
  return bank.modules.map(({ moduleId, itemIds }) => {
    if (online.has(moduleId) === evidence.has(moduleId)) throw new Error('Missing or conflicting teacher module binding: ' + moduleId)
    const binding = { moduleId, kind: online.has(moduleId) ? 'PARTICIPANT_RUNTIME' as const : 'HUMAN_EVIDENCE' as const,
      itemIds: [...itemIds], bankHash, contentVersion: bank.contentVersion, scoringVersion: bank.scoringVersion, reportVersion: bank.reportVersion }
    return { ...binding, contentHash: canonicalHash(binding) }
  })
}
