import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

/** yDSI section 8.3. Value 66 is a substantive zero; value 99 declines the item. */
export const ydsiShortScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _key, ...scoring } = definition.scoring
  const responseSets = definition.responseSets.map(set => ({
    ...set,
    options: set.options.filter(option => option.value !== 99),
  }))
  return scoreScale({ ...definition, responseSets, scoring }, answers.filter(answer => answer.responseValue !== 99))
}
