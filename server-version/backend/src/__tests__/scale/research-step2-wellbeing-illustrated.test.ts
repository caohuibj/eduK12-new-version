import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { resolveScaleReference } from '../../modules/assessment-reference/reference'
import { checkDeclaredScaleImport } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { activeScaleDeclarations } from '../../modules/scale/declarative/replacement'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { hashScaleDefinition } from '../../modules/scale/scale-definition'
import { scoreScale } from '../../modules/scale/scale-scoring'

const root = resolve(__dirname, '../../modules/scale/instruments')
const candidates = [
  { key: 'who5', c: '1.1.0', p: '1.2.0-who2024', r: '1.2.0-student', values: [3, 3, 2, 2, 2], scores: [12, 48], missing: [null, null] },
  { key: 'swls5_zh_cn_research', c: '1.0.0', p: 'none-v1', r: '1.0.0-student', values: [1, 3, 4, 6, 7], scores: [21], missing: [null] },
  { key: 'gse_zh_cn', c: '1.1.0', p: 'none-v1', r: '1.1.0-student', values: [1, 2, 3, 4, 1, 2, 3, 4, 1, 4], scores: [25], missing: [null] },
  { key: 'rses10_zh_cn_research', c: '1.0.0', p: 'none-v1', r: '1.3.0-illustrated', values: [1, 2, 3, 3, 0, 1, 2, 0, 1, 3], scores: [17], missing: [null] },
  { key: 'res9_zh_cn', c: '1.0.0', p: 'none-v1', r: '1.3.0-illustrated', values: [0, 1, 2, 3, 4, 0, 1, 2, 3], scores: [16], missing: [null] },
  { key: 'grit_s_zh_cn', c: '1.1.0', p: 'none-v1', r: '1.1.0-student', values: [1, 4, 2, 5, 1, 3, 4, 5], scores: [4.375, 4.25, 4.5], missing: [null, null, 4.5] },
] as const

test.each(candidates)('$key runs Chinese content with the chosen parameters and report before release', row => {
  const source = getScaleInstrumentSource(row.key, row.c)!
  expect(source.executable?.definition.items).toHaveLength(row.values.length)
  const validation = validateScaleInstrumentSource(source, { requireInstruction: true })
  expect(validation.issues.filter(issue => issue.severity === 'error')).toEqual([])
  const result = checkDeclaredScaleImport(root, row.key, row.c, row.p, row.r, { chinese: true })
  expect(result.language).toEqual({ contentLocale: 'zh-CN', instructionLocale: 'zh-CN', reportLocale: 'zh-CN' })
  expect(result.itemCount).toBe(row.values.length)
  expect(result.trials).toHaveLength(3)
  expect(result.artwork).toBe([row.key, row.c, row.r].join('/'))

  const { candidates: combinations, releases } = loadDeclaredScaleAssets(root, [row.key])
  expect(releases.filter(release => release.contentVersion === row.c && release.reportVersion === row.r)).toEqual([])
  const combination = combinations.find(candidate => candidate.combinationHash === result.combinationHash)!
  const { definition } = combination
  const answers = definition.items.map(({ itemCode, responseSetKey }, index) => {
    const set = definition.responseSets.find(responseSet => responseSet.key === responseSetKey)!
    const option = set.options.find(option => option.score === row.values[index])!
    return { itemCode, responseValue: option.value }
  })
  expect(scoreScale(definition, answers).scores.map(score => score.value)).toEqual(row.scores)
  expect(scoreScale(definition, answers.slice(1)).scores.map(score => score.value)).toEqual(row.missing)
  expect(combination.effectiveDisclosure?.audiences.respondent?.artwork).toBe(true)

  if (row.key === 'who5') {
    const active = activeScaleDeclarations(releases)
    expect(active.map(release => release.releaseKey)).toEqual(['who5-2026-12'])
    expect(active[0]).toMatchObject({
      replaces: 'who5-2026-11', contentVersion: row.c, parameterVersion: row.p, reportVersion: '1.3.0-popular',
      allowedEntries: ['TRAINING', 'SURVEY', 'SCHOOL', 'TEACHER'],
    })
    expect(active[0].triplet.parts.PARAMETERS.hash).toBe(combination.parts.PARAMETERS.hash)
    expect(source.usageRequirements?.allowedCommercialNatures).toEqual(['NON_COMMERCIAL'])
    const approved = releases.find(release => release.releaseKey === 'who5-2026-11')!
    expect(approved.contentVersion).toBe('1.0.0')
    expect(approved.contentHash).toBe('fb2b137e47c50d8a8139db5c4fed8b81363d66f7a268dea32cff4e8f33dc6664')

    const lastResponse = definition.responseSets[0].options.find(option => option.score === 3)!.value
    const upperAnswers = answers.map((answer, index) => index === 2 ? { ...answer, responseValue: lastResponse } : answer)
    for (const [scenario, scoreValue, bandKey] of [
      [answers, 12, 'who5_under_13'],
      [upperAnswers, 13, 'who5_from_13'],
    ] as const) {
      const score = scoreScale(definition, scenario).scores[0]
      expect(score.value).toBe(scoreValue)
      const matches = resolveScaleReference({
        policy: definition.referencePolicy, references: combination.references,
        instrumentKey: row.key, instrumentVersion: row.c, scoringVersion: definition.scoring.scoringVersion,
        score, measurementHash: hashScaleDefinition(definition),
      })
      expect(matches[0]?.criterionBand?.key).toBe(bandKey)
    }
  }

  if (row.key === 'who5' || row.key === 'grit_s_zh_cn') {
    const earlier = getScaleInstrumentSource(row.key, '1.0.0')!.executable!.definition
    expect(definition.items).toEqual(earlier.items)
    expect(definition.responseSets).toEqual(earlier.responseSets)
    expect(definition.scoring).toEqual(earlier.scoring)
  }
})
