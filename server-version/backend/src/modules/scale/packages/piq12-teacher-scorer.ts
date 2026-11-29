import type { ScaleCustomScorer } from '../scale-scoring'

/**
 * The author's 2021 scoring workbook requires all 12 answers before displaying
 * any of the three teacher scores. The separate SPSS example permits prorating.
 * This research version follows the workbook and does not impute missing answers.
 */
const scorer: ScaleCustomScorer = ({ definition, itemScores }) => {
  const values = new Map(itemScores.map(item => [item.itemCode, item.score]))
  const complete = definition.items.every(item => values.has(item.itemCode))

  return {
    scores: definition.scoring.scores.map(metric => {
      if (metric.source.type !== 'items') throw new Error('PIQ requires item-based dimensions')
      const expectedItems = metric.source.items.map(item => item.itemCode)
      const answeredItems = expectedItems.filter(itemCode => values.has(itemCode))
      const value = complete
        ? expectedItems.reduce((total, itemCode) => total + values.get(itemCode)!, 0)
        : null
      return {
        key: metric.key,
        type: metric.type,
        label: metric.label,
        direction: metric.direction,
        canonical: metric.canonical,
        displayPrecision: metric.displayPrecision,
        range: { min: 4, max: 16 },
        value,
        status: complete ? 'calculated' : 'not_calculable',
        expectedItems,
        answeredItems,
        prorated: false,
      }
    }),
    quality: complete
      ? { status: 'interpretable', flags: [] }
      : { status: 'invalid', flags: ['missing_items', 'score_not_calculable'] },
  }
}

export const piq12TeacherScorerPlugin = { key: 'piq12_teacher.complete_worksheet.1', scorer }
