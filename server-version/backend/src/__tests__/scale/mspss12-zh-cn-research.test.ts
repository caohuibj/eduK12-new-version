import ExcelJS from 'exceljs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { legacyColumns } from '../../modules/scale/component-import/ordinary-columns'
import { parseComponentWorkbook } from '../../modules/scale/component-import/excel'
import { checkDeclaredScaleImport } from '../../modules/scale/declarative/check'
import { loadDeclaredScaleAssets } from '../../modules/scale/declarative/load'
import { validateAudienceReport } from '../../modules/scale/library/audience-report-gate'
import {
  getScaleInstrumentSource,
  listScaleInstrumentSources,
} from '../../modules/scale/onboarding/instrument-registry'
import { validateScaleInstrumentSource } from '../../modules/scale/onboarding/validate-instrument'
import { evaluateInstrumentEligibility } from '../../modules/scale/policy/eligibility'
import { scoreScale } from '../../modules/scale/scale-scoring'
import releaseReport from '../../modules/scale/instruments/mspss12_zh_cn_research/reports/1.0.0-student.json'

const toolKey = 'mspss12_zh_cn_research'
const contentVersion = '1.0.0'
const parameterVersion = 'none-v1'
const reportVersion = '1.0.0-student'
const instrumentRoot = resolve(__dirname, '../../modules/scale/instruments')

test('MSPSS-12 runs the exact Chinese score and illustrated C/P/R without a release', () => {
  const source = getScaleInstrumentSource(toolKey, contentVersion)!
  expect(source.executable?.contentLocale).toBe('zh-CN')
  expect(source.executable?.releaseStatus).toBe('DRAFT')
  expect(source.executable?.definition.license.status).toBe('unknown')
  expect(getScaleInstrumentSource('mspss12_en', contentVersion)?.executable).toBeUndefined()

  const validation = validateScaleInstrumentSource(source, { requireInstruction: true })
  expect(validation.issues.filter(issue => issue.severity === 'error')).toEqual([])
  const definition = source.executable!.definition
  expect(definition.items).toHaveLength(12)
  expect(definition.responseSets[0].options.map(option => option.score)).toEqual([1, 2, 3, 4, 5, 6, 7])
  expect(definition.scoring.itemRules.every(rule => rule.transform.type === 'identity')).toBe(true)
  expect(definition.items[8].content).toContain('我有朋友')
  expect(definition.items[10].content).toContain('当我要做决定时')

  const { candidates, releases } = loadDeclaredScaleAssets(instrumentRoot, [toolKey])
  expect(releases).toEqual([])
  expect(candidates).toHaveLength(1)
  const [candidate] = candidates
  expect(validateAudienceReport(candidate.definition)).toEqual([])
  expect(candidate.definition.referencePolicy).toEqual({ type: 'none' })
  expect(candidate.effectiveDisclosure?.audiences.subject).toMatchObject({
    numericScores: true, individualInterpretations: true, artwork: true, rawAnswers: false, itemScores: false,
  })
  expect(candidate.effectiveDisclosure?.audiences.teacher).toMatchObject({ numericScores: false, artwork: false })
  expect(candidate.effectiveDisclosure?.audiences.researcher).toMatchObject({ numericScores: false, artwork: false })

  const trial = checkDeclaredScaleImport(instrumentRoot, toolKey, contentVersion, parameterVersion, reportVersion)
  expect(trial.itemCount).toBe(12)
  expect(trial.trials).toHaveLength(3)
  expect(trial.scores).toEqual(['support_total', 'family_support', 'friends_support', 'significant_other_support'])
  expect(trial.artwork).toBe(releaseReport.report.artworkKey)

  const pattern = [5, 5, 2, 2, 5, 7, 7, 2, 7, 5, 2, 7]
  const answers = definition.items.map(({ itemCode }, index) => ({ itemCode, responseValue: String(pattern[index]) }))
  expect(scoreScale(definition, answers).scores.map(score => score.value)).toEqual([56 / 12, 2, 7, 5])
  expect(scoreScale(definition, answers.slice(1)).scores.map(score => score.value)).toEqual([null, 2, 7, null])

  const applicability = source.applicability!
  const context = ['birthYearMonth', 'gradeLevel'] as const
  expect(evaluateInstrumentEligibility(applicability, {
    respondentType: 'SELF', subject: { ageMonths: 144, gradeLevel: '7' }, availableContextKeys: [...context],
  }).outcome).toBe('ELIGIBLE')
  expect(evaluateInstrumentEligibility(applicability, {
    respondentType: 'SELF', subject: { ageMonths: 228, gradeLevel: '12' }, availableContextKeys: [...context],
  }).outcome).toBe('INELIGIBLE')
  expect(evaluateInstrumentEligibility(applicability, {
    respondentType: 'PARENT', subject: { ageMonths: 162, gradeLevel: '8' }, availableContextKeys: [...context],
  }).outcome).toBe('INELIGIBLE')
  expect(evaluateInstrumentEligibility(applicability, { respondentType: 'SELF', availableContextKeys: [] }).outcome)
    .toBe('INDETERMINATE')
})

test('the standard admin workbook preview parser accepts the real Chinese content and all three components', async () => {
  const source = listScaleInstrumentSources().find(item => item.identity.instrumentKey === toolKey)!
  const { items, responseSets, scoring, report, referencePolicy, ...definition } = source.executable!.definition
  const workbook = new ExcelJS.Workbook()
  for (const [name, columns] of Object.entries(legacyColumns)) {
    workbook.addWorksheet(name).addRow(columns)
  }
  const metadata = {
    title: source.catalog.identity.canonicalName,
    catalog: source.catalog,
    instruction: source.instruction,
    applicability: source.applicability,
    dataCeiling: source.dataCeiling,
    localization: source.localization,
    usageRequirements: source.usageRequirements,
  }
  workbook.getWorksheet('基本信息')!.addRow([
    toolKey, 'MSPSS‑12 简体预览', '', '', contentVersion, parameterVersion, reportVersion,
    'PROVIDED', 'PROVIDED', JSON.stringify(definition), JSON.stringify(metadata),
  ])
  for (const item of items) workbook.getWorksheet('题目')!.addRow([toolKey, JSON.stringify(item)])
  for (const set of responseSets) workbook.getWorksheet('选项')!.addRow([toolKey, JSON.stringify(set)])
  workbook.getWorksheet('计分')!.addRow([toolKey, JSON.stringify(scoring)])
  workbook.getWorksheet('参数')!.addRow([toolKey, JSON.stringify({ referencePolicy, references: [] })])
  workbook.getWorksheet('报告')!.addRow([toolKey, JSON.stringify({
    definition: releaseReport.report, parameterVersion, reportVisibility: releaseReport.reportVisibility,
  })])

  const preview = await parseComponentWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()))
  expect(preview.entries).toHaveLength(1)
  expect(preview.entries[0].issues).toEqual([])
  const draft = preview.entries[0].draft!
  expect(draft.toolKey).toBe(toolKey)
  expect(draft.changedParts.CONTENT?.definition.items).toEqual(items)
  expect(draft.changedParts.PARAMETERS?.version).toBe(parameterVersion)
  expect(draft.changedParts.REPORT?.version).toBe(reportVersion)
})
