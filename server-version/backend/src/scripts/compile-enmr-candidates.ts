import { createHash } from 'node:crypto'
import { linkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { canonicalHash } from '../modules/assessment-runtime/canonical'
import { compileMatrixFixedForms, type MatrixAgeBand, type MatrixFixedForm, type MatrixFormProtocol } from '../modules/cognitive-ability/matrix/forms'
import { matrixCellHash, renderMatrixCell, type MatrixCell } from '../modules/cognitive-ability/matrix/geometry'
import { generateMatrixCandidateBanks, matrixGeneratorVersion, type MatrixCandidateBank } from '../modules/cognitive-ability/matrix/generator'

const ages = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] as const
const usage = 'node --import tsx src/scripts/compile-enmr-candidates.ts --seed <seed> --generated-at <ISO UTC> --output <new-file.json>'

function compileRenderedAssets(banks: readonly MatrixCandidateBank[]) {
  const assets = new Map<string, ReturnType<typeof renderMatrixCell>>()
  function register(cell: MatrixCell) {
    const hash = matrixCellHash(cell)
    if (!assets.has(hash)) assets.set(hash, renderMatrixCell(cell))
    return hash
  }
  const items = banks.flatMap(bank => bank.items.map(item => {
    const cells = item.grid.map(cell => cell === null ? null : register(cell))
    const options = item.mode === 'choice' ? Object.fromEntries(item.options.map(option => [option.optionId, register(option.cell)])) : {}
    const target = item.mode === 'choice' ? options[item.key] : register(item.target)
    if (target !== item.validationTrace.completionHash) throw new Error('Matrix rendered artifact does not match the independent solver')
    return [item.itemId, { cells, options, target }] as const
  }))
  return { assetsByHash: Object.fromEntries(assets), itemAssets: Object.fromEntries(items) }
}

export function compileEnmrCandidateArtifact(seed: string, generatedAt: string) {
  const banks = generateMatrixCandidateBanks(seed)
  function compile(bank: MatrixCandidateBank, protocol: MatrixFormProtocol, excludeForms?: readonly MatrixFixedForm[]) {
    const lane = 'band' in protocol ? protocol.band : 'bands' in protocol ? protocol.bands.join('-') : 'research'
    return compileMatrixFixedForms({
      bankVersion: bank.bankVersion,
      items: bank.items,
      protocol,
      seed: [seed, protocol.kind, lane].join('/'),
      generatedAt,
      use: 'CANDIDATE',
      excludeForms,
    })
  }
  const enmrFixed = new Map<MatrixAgeBand, readonly MatrixFixedForm[]>()
  for (const band of ages) enmrFixed.set(band, compile(banks.choice, { kind: 'ENMR_FIXED', band }))
  const enmrPair = (band: MatrixAgeBand) => enmrFixed.get(band)!
  const forms = {
    enmrFixed: [...enmrFixed.values()].flat(),
    t07: ages.flatMap(band => compile(banks.choice, { kind: 'T07_FIXED', band }, enmrPair(band))),
    construction: ages.flatMap(band => compile(banks.construction, { kind: 'ENMR_CONSTRUCTION', band })),
    highRange: compile(banks.choice, { kind: 'ENMR_HIGH_RANGE' }),
    links: ages.slice(1).flatMap((band, index) => {
      const prior = ages[index]
      return compile(banks.choice, { kind: 'ENMR_LINK', bands: [prior, band] }, [...enmrPair(prior), ...enmrPair(band)])
    }),
  }
  const rendered = compileRenderedAssets(Object.values(banks))
  const manifest = {
    schemaVersion: 1 as const,
    stage: 'DRAFT_ENGINEERING_CANDIDATE' as const,
    generatorVersion: matrixGeneratorVersion,
    generatedAt,
    seed,
    renderedAssetsSha256: canonicalHash(rendered),
    bankHashes: { choice: banks.choice.bankHash, construction: banks.construction.bankHash },
    formHashes: Object.values(forms).flat().map(form => ({ formId: form.formId, formHash: form.formHash })),
  }
  return { manifest, manifestSha256: canonicalHash(manifest), banks, forms, rendered }
}

function writeNewArtifact(path: string, payload: string) {
  const output = resolve(path)
  const scratch = mkdtempSync(join(dirname(output), '.enmr-compile-'))
  try {
    const temp = join(scratch, 'candidate.json')
    writeFileSync(temp, payload, { flag: 'wx', mode: 0o600 })
    // Publish a complete file atomically without replacing an existing artifact.
    linkSync(temp, output)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

function main() {
  const { values } = parseArgs({
    options: { seed: { type: 'string' }, 'generated-at': { type: 'string' }, output: { type: 'string' }, help: { type: 'boolean' } },
  })
  if (values.help) {
    console.log(usage)
    return
  }
  const { seed, 'generated-at': generatedAt, output } = values
  if (!seed?.trim() || seed.length > 120 || !generatedAt || !output || !output.endsWith('.json')) throw new Error(usage)
  const artifact = compileEnmrCandidateArtifact(seed, generatedAt)
  const payload = JSON.stringify(artifact) + '\n'
  writeNewArtifact(output, payload)
  console.log(JSON.stringify({
    stage: artifact.manifest.stage,
    output: resolve(output),
    sha256: createHash('sha256').update(payload).digest('hex'),
    manifestSha256: artifact.manifestSha256,
    forms: artifact.manifest.formHashes.length,
  }))
}

if (require.main === module) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
