import { scoreScale, type ScaleCustomScorerInput, type ScaleCustomScorer, type ScaleQuality, type ScaleScoreValue } from '../scale-scoring'

function scoreDeclaredValues({ definition, answers }: ScaleCustomScorerInput) {
  const { scorerKey: _customKey, ...scoring } = definition.scoring
  return scoreScale({ ...definition, scoring }, answers)
}

/** Returns the original item scores; only resolves the validated paper-total or impact rule. */
const replaceOne = (scores: ScaleScoreValue[], key: string, value: number | null): ScaleScoreValue[] =>
  scores.map(score => score.key === key
    ? { ...score, value, status: value === null ? 'not_calculable' : 'calculated', prorated: false }
    : score)

function scoreQuality(scores: ScaleScoreValue[], flags: ScaleQuality['flags']): ScaleQuality {
  const missing = scores.some(score => score.canonical && score.value === null)
  return {
    status: missing ? 'invalid' : 'interpretable',
    flags: missing ? [...new Set([...flags, 'score_not_calculable' as const])] : [],
  }
}

const paperResultScorer: ScaleCustomScorer = input => {
  const base = scoreDeclaredValues(input)
  const values = new Map(base.scores.map(score => [score.key, score.value]))
  const difficulties = ['emotional', 'conduct', 'hyperactivity', 'peer'].map(key => values.get(key))
  const reported = values.get('total_difficulties')
  const complete = difficulties.filter((value): value is number => typeof value === 'number')
  // Preserve a supplied overall score if the source report omits one of the component scores.
  if (reported == null || complete.length !== 4 || reported === complete.reduce((sum, value) => sum + value, 0)) {
    return { scores: base.scores, quality: base.quality }
  }
  const scores = replaceOne(base.scores, 'total_difficulties', null)
  return { scores, quality: scoreQuality(scores, base.quality.flags) }
}

const extendedPaperResultScorer: ScaleCustomScorer = input => {
  const base = paperResultScorer(input)
  const gate = input.answers.find(answer => answer.itemCode === 'PAPER_GATE')?.responseValue
  if (gate === '1' || gate === '2' || gate === '3') return base
  const reported = base.scores.find(score => score.key === 'impact')?.value
  const structuralZero = gate === '0' && (reported == null || reported === 0)
  const scores = replaceOne(base.scores, 'impact', structuralZero ? 0 : null)
  return { scores, quality: scoreQuality(scores, base.quality?.flags ?? []) }
}

const studentImpactScorer: ScaleCustomScorer = input => {
  const base = scoreDeclaredValues(input)
  const overall = input.answers.find(answer => answer.itemCode === 'SDQS_overall')?.responseValue
  if (overall !== undefined && overall !== '0') return { scores: base.scores, quality: base.quality }
  const scores = replaceOne(base.scores, 'impact', overall === '0' ? 0 : null)
  return { scores, quality: scoreQuality(scores, base.quality.flags) }
}

export const sdqPaperResultPlugin = { key: 'sdq.paper-result.v1', scorer: paperResultScorer }
export const sdqStudentImpactPlugin = { key: 'sdq.student-impact.v1', scorer: studentImpactScorer }

export const sdqExtendedPaperResultPlugin = { key: 'sdq.extended-paper-result.v1', scorer: extendedPaperResultScorer }
