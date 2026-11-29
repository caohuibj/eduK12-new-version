import {lstatSync, readFileSync, readdirSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {z} from 'zod'
import {reportArtworkKeySchema} from '../../measurement-content/report-artwork'
import {frozenTripletInstruction, type Triplet} from '../../survey/standard-triplet.model'
import {getScaleInstrumentSource} from '../onboarding/instrument-registry'
import {validateScaleInstrumentSource} from '../onboarding/validate-instrument'
import {computeDeclaredStandardTrial} from '../../survey/standard-triplet.trial'
import {validateAudienceReport} from '../library/audience-report-gate'
import {loadDeclaredScaleAssets, type DeclaredScaleRelease} from './load'

const imageSchema = z.object({
  file: z.string().regex(/^[a-z][a-z0-9_-]*\.webp$/),
  alt: z.string().trim().min(1).max(400), width: z.number().int().min(64).max(4096), height: z.number().int().min(64).max(4096),
}).strict()
const artworkSchema = z.object({
  schemaVersion: z.literal(1), artworkKey: z.string(), hero: imageSchema.optional(),
  bands: z.array(imageSchema.extend({scoreKey: z.string().min(1), bandKey: z.string().min(1)})).max(100),
}).strict().refine(value => Boolean(value.hero || value.bands.length), 'Artwork requires a hero or a band image')
const illustrationKeyPattern = /^[a-z][a-z0-9_-]{0,119}$/

function requireWebp(path: string) {
  if (!lstatSync(path).isFile()) throw new Error(`${path}: expected a regular WebP file`)
  const file = readFileSync(path)
  if (file.length < 30 || file.toString('ascii', 0, 4) !== 'RIFF' || file.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error(`${path}: invalid WebP file`)
  }
}

/** Declarative images must already be available to the installed renderer.
 * Managed ASSET references are checked against the asset store on publication. */
export function assertDeclaredScaleArtwork(triplet: Triplet, repoRoot: string) {
  const report = triplet.definition.report as Triplet['definition']['report'] & {artworkKey?: string; illustrationKey?: string}
  const template = triplet.template as (NonNullable<Triplet['template']> & {artworkKey?: string; illustrationKey?: string}) | null
  const frontend = join(repoRoot, 'server-version/frontend/src')
  for (const key of new Set([report.artworkKey, template?.artworkKey])) {
    if (key === undefined) continue
    const prefix = `${triplet.toolKey}/${triplet.instrumentVersion}/`
    if (!reportArtworkKeySchema.safeParse(key).success || !key.startsWith(prefix)) {
      throw new Error(`Artwork ${key} does not match the report's tool and content version ${prefix}`)
    }
    const directory = join(frontend, 'scale-report-artwork', key)
    const manifestPath = join(directory, 'report-artwork.json')
    if (!lstatSync(manifestPath).isFile()) throw new Error(`${manifestPath}: expected a regular artwork manifest`)
    const manifest = artworkSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')))
    if (manifest.artworkKey !== key) throw new Error(`${manifestPath}: artworkKey does not match the declared report`)
    const bands = new Set(report.interpretations.flatMap(entry => entry.bands.map(band => `${entry.scoreKey}/${band.key}`)))
    for (const block of template?.blocks ?? []) if (block.type === 'REFERENCE_BAND') bands.add(`${block.metricKey}/${block.bandKey}`)
    const seen = new Set<string>()
    for (const band of manifest.bands) {
      const bandKey = `${band.scoreKey}/${band.bandKey}`
      if (!bands.has(bandKey) || seen.has(bandKey)) throw new Error(`${manifestPath}: unknown or duplicate artwork band ${bandKey}`)
      seen.add(bandKey)
    }
    for (const file of new Set([...(manifest.hero ? [manifest.hero.file] : []), ...manifest.bands.map(band => band.file)])) {
      requireWebp(join(directory, file))
    }
  }
  for (const key of new Set([report.illustrationKey, template?.illustrationKey])) {
    if (key === undefined) continue
    if (!illustrationKeyPattern.test(key)) throw new Error(`Invalid illustration key ${key}`)
    const assets = join(frontend, 'assets')
    if (readdirSync(assets).includes(key + '.webp')) {
      requireWebp(join(assets, key + '.webp'))
    } else {
      const directory = join(assets, key)
      if (!lstatSync(directory).isDirectory()) throw new Error(`No illustration assets for ${key}`)
      const files = readdirSync(directory).filter(name => name.endsWith('.webp'))
      if (!files.length) throw new Error(`No illustration assets for ${key}`)
      files.forEach(file => requireWebp(join(directory, file)))
    }
  }
}

// Uniform responses can violate the original skip rules or select only missing values.
const conditionalResearchScorers = new Set([
  'cats2.care.dimensional', 'cats2.self.dimensional', 'crafft.v21.branches',
  'esq.child.corcplus', 'esq.parent.corcplus', 'esq.teen.corcplus',
])

function checkResearchDraftTrial(triplet: Triplet) {
  const source = getScaleInstrumentSource(triplet.toolKey, triplet.instrumentVersion)
  const executable = source?.executable
  const scorerKey = triplet.definition.scoring.scorerKey
  if (!source || executable?.releaseStatus !== 'DRAFT' || !scorerKey || !conditionalResearchScorers.has(scorerKey)) {
    return computeDeclaredStandardTrial(triplet)
  }

  const issues = validateScaleInstrumentSource(source).issues.filter(issue => issue.severity === 'error')
  if (issues.length) throw new Error(issues.map(issue => issue.message).join('、'))
  const completed = executable.goldenCases.filter(fixture => fixture.expected.quality === 'interpretable'
    && triplet.definition.scoring.scores.every(score => Number.isFinite(fixture.expected.scores[score.key])))
  if (completed.length < 2) throw new Error(`${triplet.toolKey}: 缺少可用于报告试算的有效研究作答`)
  return computeDeclaredStandardTrial(triplet, completed.map(fixture => fixture.answers))
}

export function checkDeclaredScaleReleases(
  root: string,
  options: {toolKeys?: readonly string[]; repoRoot?: string} = {},
): DeclaredScaleRelease[] {
  const {releases, candidates} = loadDeclaredScaleAssets(root, options.toolKeys)
  const repoRoot = options.repoRoot ?? resolve(root, '../../../../../..')
  const published = new Set(releases.map(release => release.triplet.combinationHash))
  for (const triplet of candidates) {
    assertDeclaredScaleArtwork(triplet, repoRoot)
    if (published.has(triplet.combinationHash)) computeDeclaredStandardTrial(triplet)
    else checkResearchDraftTrial(triplet)
  }
  return releases
}

/** The research catalog requires a Chinese edition even when a reference edition shares its name. */
export function checkChineseResearchEdition(triplet: Triplet) {
  const source = getScaleInstrumentSource(triplet.toolKey, triplet.instrumentVersion)
  const instruction = frozenTripletInstruction(triplet)
  const contentLocale = source?.executable?.contentLocale
  const reportLocale = triplet.definition.report.audienceContract?.locale
  const isChinese = (tag: string | undefined) => /^zh(?:-|$)/i.test(tag ?? '')
  if (!isChinese(contentLocale) || !isChinese(reportLocale) || !instruction || !isChinese(instruction.language)) {
    throw new Error(`${triplet.toolKey}: 中文研究导入需要实际中文题本、中文指导语和中文报告`)
  }

  // A numeric anchor, unit or scale abbreviation can be valid without translation.
  // Flag words in visible fields; equivalence and reading level are reviewed separately.
  const englishProse = (text: string) => !/\p{Script=Han}/u.test(text) && /[a-z]/.test(text) && /[a-z]{2}/i.test(text)
  const checkText = (text: string, field: string) => {
    if (englishProse(text)) throw new Error(`${triplet.toolKey}: 请复核可能漏译的文字（${field}）`)
  }
  checkText(instruction.text, '指导语')
  for (const item of triplet.definition.items) checkText(item.content, item.itemCode)
  for (const set of triplet.definition.responseSets) {
    for (const option of set.options) checkText(option.label, `${set.key} / ${option.value}`)
  }
  const template = triplet.template
  if (!template) throw new Error(`${triplet.toolKey}: 缺少中文报告模板`)
  if (template.title) checkText(template.title, '报告标题')
  for (const block of template.blocks) {
    if (block.type === 'TEXT' || block.type === 'REFERENCE_BAND') checkText(block.text, '报告正文')
    if (block.type === 'REFERENCE_BAND') for (const line of block.guidance) checkText(line, '报告建议')
    if (block.type === 'METRIC' && block.label) checkText(block.label, '分数名称')
    if (block.type === 'CHART' && block.caption) checkText(block.caption, '图表说明')
    if (block.type === 'ASSET') checkText(block.alt, '配图说明')
  }
  for (const line of template.limitations) checkText(line, '解释范围')
  if (template.disclaimer) checkText(template.disclaimer, '报告说明')
  return {contentLocale, instructionLocale: instruction.language, reportLocale}
}

/** Technical evidence for one import under review, independent of its publication state. */
export function checkDeclaredScaleImport(root: string, toolKey: string, content: string, parameters: string, report: string,
  options: {chinese?: boolean} = {},
) {
  const {candidates} = loadDeclaredScaleAssets(root, [toolKey])
  const triplet = candidates.find(candidate => candidate.instrumentVersion === content
    && candidate.parts.PARAMETERS.version === parameters && candidate.parts.REPORT.version === report)
  if (!triplet || !triplet.parts.PARAMETERS.payload || !triplet.parts.REPORT.payload || !triplet.template) {
    throw new Error(`${toolKey}: 缺少可执行的精确 C/P/R 组合 ${content} / ${parameters} / ${report}`)
  }
  const {definition, template} = triplet
  const issues = validateAudienceReport(definition)
  if (issues.length) throw new Error(`${toolKey}: ${issues.map(issue => issue.message).join('、')}`)
  const audiences = Object.entries(triplet.effectiveDisclosure?.audiences ?? {})
    .filter(([, access]) => access.numericScores && access.individualInterpretations
      && (access.artwork ?? (access.educationalContent || access.individualInterpretations)))
    .map(([audience]) => audience)
  if (!audiences.length) throw new Error(`${toolKey}: 缺少可同时读取分数、解读与配图的报告受众`)
  const hasText = template.blocks.some(block => block.type === 'TEXT' || block.type === 'REFERENCE_BAND')
  const managedImages = template.blocks.filter(block => block.type === 'ASSET').map(block => block.assetId)
  const artwork = template.artworkKey ?? template.illustrationKey
  if (!hasText || (!artwork && !managedImages.length)) {
    throw new Error(`${toolKey}: 目标报告缺少解读文字或配图`)
  }
  assertDeclaredScaleArtwork(triplet, resolve(root, '../../../../../..'))
  const language = options.chinese ? checkChineseResearchEdition(triplet) : undefined
  const trials = computeDeclaredStandardTrial(triplet)
  return {
    ...(language ? {language} : {}),
    toolKey, content, parameters, report, combinationHash: triplet.combinationHash,
    itemCount: definition.items.length, scores: definition.scoring.scores.map(score => score.key),
    referencePolicy: definition.referencePolicy.type, audiences, artwork, managedImages,
    trials: trials.map(trial => ({caseIndex: trial.caseIndex, recordHash: trial.recordHash})),
  }
}
