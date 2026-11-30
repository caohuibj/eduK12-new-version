import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import {
  assertMatrixFormIntegrity, compileMatrixFixedForms, type MatrixAgeBand, type MatrixFixedForm, type MatrixFormBankItem,
} from '../../modules/cognitive-ability/matrix/forms'
import {
  admitExternalMatrixArchive, EXTERNAL_MATRIX_SOURCES, type ExternalMatrixArchiveManifest, type ExternalMatrixRightsReview,
} from '../../modules/cognitive-ability/matrix/external-rights'

const families = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08'] as const
const levels = [1, 2, 3, 4, 5] as const
const bankVersion = 'matrix-fixture-1'
const optionIds = ['A', 'B', 'C', 'D', 'E', 'F']
const draftBank = (['choice', 'construction'] as const).flatMap(mode => families.flatMap(ruleFamily => levels.flatMap(designLevel =>
  Array.from({ length: 20 }, (_, index): MatrixFormBankItem => {
    const itemId = [mode, ruleFamily, designLevel, index].join('-')
    return {
      itemId, familyId: itemId, bankVersion, mode, ruleFamily, designLevel,
      stage: index < 16 ? 'FORMAL' : 'PRACTICE', stimulusHash: canonicalHash(itemId),
      optionIds: mode === 'choice' ? optionIds : [],
      key: mode === 'choice' ? optionIds[index % optionIds.length] : null,
      reviewStatus: 'DRAFT', rightsStatus: 'INTERNAL_PENDING',
    }
  }))))
const approvedBank = draftBank.map(item => ({ ...item, reviewStatus: 'APPROVED', rightsStatus: 'ALLOWED' } as const))
const candidate = {
  bankVersion, items: draftBank, seed: 'fixture-seed', generatedAt: '2026-11-30T12:00:00.000Z', use: 'CANDIDATE',
} as const
const pilot = { ...candidate, items: approvedBank, use: 'REVIEWED_PILOT' } as const

const pool = new Map(draftBank.map(item => [item.itemId, item]))
const formItems = (form: MatrixFixedForm) => form.orderedItemIds.map(id => pool.get(id)!)
const asSet = (form: MatrixFixedForm) => new Set([...form.orderedItemIds, ...form.practiceItemIds].map(id => pool.get(id)!.familyId))
const disjoint = (first: MatrixFixedForm, second: MatrixFixedForm) => [...asSet(first)].every(id => !asSet(second).has(id))

describe('fixed matrix forms', () => {
  const cases: readonly [MatrixAgeBand, readonly number[], number][] = [
    ['A0', [8, 4, 0, 0, 0], 3], ['A1', [6, 8, 4, 0, 0], 3], ['A2', [4, 8, 8, 4, 0], 4],
    ['A3', [4, 8, 8, 4, 0], 4], ['A4', [4, 8, 10, 8], 6], ['A5', [4, 8, 10, 8], 6],
    ['A6', [4, 8, 10, 8], 6], ['A7', [4, 8, 10, 8], 6],
  ]

  it.each(cases)('enforces %s difficulty, coverage, options and disjoint forms', (band, counts, options) => {
    const protocol = { kind: 'ENMR_FIXED', band } as const
    const [formA, formB] = compileMatrixFixedForms({ ...candidate, protocol })
    expect(disjoint(formA, formB)).toBe(true)
    for (const form of [formA, formB]) {
      assertMatrixFormIntegrity(form, draftBank)
      const rows = formItems(form)
      expect(rows).toHaveLength(counts.reduce((sum, count) => sum + count, 0))
      expect(form.practiceItemIds).toHaveLength(3)
      expect(form.eligibility.proctorRequired).toBe(band === 'A0')
      expect(form.eligibility.use).toBe('CANDIDATE')
      expect(new Set(rows.map(row => row.ruleFamily)).size).toBeGreaterThanOrEqual(band >= 'A4' ? 8 : 6)
      const observedCounts = new Array(counts.length).fill(0)
      const positions = new Array(options).fill(0)
      for (const row of rows) {
        const shown = form.optionsPermutation[row.itemId]
        expect(shown).toHaveLength(options)
        positions[shown.indexOf(row.key!)]++
        observedCounts[Math.min(row.designLevel - 1, counts.length - 1)]++
      }
      expect(observedCounts).toEqual(counts)
      expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(1)
    }
  })

  it('compiles deterministically regardless of bank serialization order and preserves reviewed replay after withdrawal', () => {
    const protocol = { kind: 'ENMR_FIXED', band: 'A4' } as const
    const forms = compileMatrixFixedForms({ ...pilot, protocol })
    expect(compileMatrixFixedForms({ ...pilot, protocol, items: [...approvedBank].reverse() })).toEqual(forms)
    expect(Object.isFrozen(forms[0].optionsPermutation)).toBe(true)
    expect(() => compileMatrixFixedForms({ ...pilot, protocol, items: draftBank })).toThrow(/insufficient eligible templates/)
    const withdrawn = approvedBank.map(item => ({ ...item, reviewStatus: 'WITHDRAWN', rightsStatus: 'REVOKED' } as const))
    assertMatrixFormIntegrity(forms[0], withdrawn)
    const first = forms[0].orderedItemIds[0]
    const drifted = draftBank.map(item => item.itemId === first ? { ...item, key: item.key === 'A' ? 'B' : 'A' } : item)
    expect(() => assertMatrixFormIntegrity(forms[0], drifted)).toThrow(/source identity/)
  })

  it('separates T07, the high-range research form and construction', () => {
    const enmr = compileMatrixFixedForms({ ...pilot, protocol: { kind: 'ENMR_FIXED', band: 'A4' } })
    const protocol = { kind: 'T07_FIXED', band: 'A4' } as const
    expect(() => compileMatrixFixedForms({ ...pilot, protocol })).toThrow(/ENMR A\/B/)
    const [t07] = compileMatrixFixedForms({ ...pilot, protocol, excludeForms: enmr })
    expect(t07.orderedItemIds).toHaveLength(24)
    expect(enmr.every(form => disjoint(form, t07))).toBe(true)

    const [high] = compileMatrixFixedForms({ ...candidate, protocol: { kind: 'ENMR_HIGH_RANGE' }, excludeForms: enmr })
    expect(high.eligibility).toMatchObject({ band: null, researchOnly: true })
    expect(formItems(high).filter(item => item.designLevel >= 4)).toHaveLength(14)
    expect(formItems(high).every(item => item.designLevel >= 2)).toBe(true)

    const [construct] = compileMatrixFixedForms({ ...candidate, protocol: { kind: 'ENMR_CONSTRUCTION', band: 'A0' } })
    expect(construct.eligibility).toMatchObject({ mode: 'construction', proctorRequired: true, researchOnly: true })
    expect(construct.orderedItemIds).toHaveLength(12)
    expect(construct.optionsPermutation).toEqual({})
    assertMatrixFormIntegrity(construct, draftBank)
  })

  it('gives adjacent research links exactly 20% identical frozen anchor presentations and excludes tested forms', () => {
    const fixed = (band: MatrixAgeBand) => compileMatrixFixedForms({ ...candidate, protocol: { kind: 'ENMR_FIXED', band } })
    const reference = [...fixed('A1'), ...fixed('A2')]
    const protocol = { kind: 'ENMR_LINK', bands: ['A1', 'A2'] } as const
    expect(() => compileMatrixFixedForms({ ...candidate, protocol })).toThrow(/ENMR A\/B/)
    const [left, right] = compileMatrixFixedForms({ ...candidate, protocol, excludeForms: reference })
    for (const form of [left, right]) {
      expect(form.orderedItemIds).toHaveLength(15)
      expect(form.sharedAnchorIds).toHaveLength(3)
      expect(form.eligibility.researchOnly).toBe(true)
      expect(reference.every(excluded => disjoint(form, excluded))).toBe(true)
      assertMatrixFormIntegrity(form, draftBank)
    }
    expect(left.sharedAnchorIds).toEqual(right.sharedAnchorIds)
    expect(left.orderedItemIds.filter(id => right.orderedItemIds.includes(id)).sort()).toEqual([...left.sharedAnchorIds].sort())
    for (const id of left.sharedAnchorIds) {
      expect(left.optionsPermutation[id]).toEqual(right.optionsPermutation[id])
      expect(left.sourceHashes[id]).toBe(right.sourceHashes[id])
    }
  })

  it('compiles the generated banks through every age form, adjacent anchor pair and high range', () => {
    const banks = generateMatrixCandidateBanks('integration-smoke-enmr')
    const choice = { ...candidate, bankVersion: banks.choice.bankVersion, items: banks.choice.items }
    const construction = { ...candidate, bankVersion: banks.construction.bankVersion, items: banks.construction.items }
    const fixed = new Map<MatrixAgeBand, readonly MatrixFixedForm[]>()
    for (const [band] of cases) {
      const enmr = compileMatrixFixedForms({ ...choice, protocol: { kind: 'ENMR_FIXED', band } })
      fixed.set(band, enmr)
      const [t07] = compileMatrixFixedForms({ ...choice, protocol: { kind: 'T07_FIXED', band }, excludeForms: enmr })
      const [r02] = compileMatrixFixedForms({ ...construction, protocol: { kind: 'ENMR_CONSTRUCTION', band } })
      for (const form of [...enmr, t07]) assertMatrixFormIntegrity(form, choice.items)
      assertMatrixFormIntegrity(r02, construction.items)
    }
    for (let index = 0; index < cases.length - 1; index++) {
      const [left] = cases[index]
      const [right] = cases[index + 1]
      const links = compileMatrixFixedForms({
        ...choice, protocol: { kind: 'ENMR_LINK', bands: [left, right] }, excludeForms: [...fixed.get(left)!, ...fixed.get(right)!],
      })
      for (const link of links) assertMatrixFormIntegrity(link, choice.items)
    }
    const [high] = compileMatrixFixedForms({ ...choice, protocol: { kind: 'ENMR_HIGH_RANGE' } })
    expect(high.orderedItemIds).toHaveLength(24)
    assertMatrixFormIntegrity(high, choice.items)
    const altered = choice.items.map(item => item.itemId === high.orderedItemIds[0] ? { ...item, grid: [...item.grid].reverse() } : item)
    expect(() => assertMatrixFormIntegrity(high, altered)).toThrow(/source identity/)
  })

  it('rejects geometrically duplicated identities assigned to different families and a tampered frozen form', () => {
    const input = { ...candidate, protocol: { kind: 'ENMR_FIXED', band: 'A0' } } as const
    const [form] = compileMatrixFixedForms(input)
    const badBank = [...draftBank, { ...draftBank[0], itemId: 'clone-item', familyId: 'clone-family' }]
    expect(() => compileMatrixFixedForms({ ...input, items: badBank })).toThrow(/inconsistent template family/)
    const edited = { ...form, orderedItemIds: [...form.orderedItemIds].reverse() }
    expect(() => assertMatrixFormIntegrity(edited, draftBank)).toThrow(/frozen form identity/)
  })
})

describe('OMIB archive rights gate', () => {
  const roles = ['LICENSE', 'ITEM_DATA', 'STIMULUS', 'GENERATOR', 'ANALYSIS'] as const
  const archiveFiles = roles.map(role => ({ path: role + '.txt', bytes: Buffer.from('synthetic-fixture/' + role) }))
  const manifest: ExternalMatrixArchiveManifest = {
    schemaVersion: 1, source: 'OMIB', archiveVersion: 'fixture-1', archiveUrl: 'https://example.org/archive',
    authors: ['Synthetic fixture'], sourceParameterModel: 'fixture-model', sourceSampleReference: 'fixture-sample',
    files: archiveFiles.map(({ path, bytes }, index) => ({
      path, role: roles[index], sha256: createHash('sha256').update(bytes).digest('hex'), license: 'fixture-license',
    })),
  }
  const review: ExternalMatrixRightsReview = {
    decision: 'APPROVED', scope: 'CONTROLLED_NONCOMMERCIAL_RESEARCH', manifestHash: canonicalHash(manifest),
    reviewId: 'fixture-review', rightsReviewerId: 'fixture-rights', maintainerReviewerId: 'fixture-maintainer',
    licenseCompatibilityRef: 'fixture-evidence', files: manifest.files.map(file => ({
      path: file.path, sha256: file.sha256, permissions: ['INTERNAL_RESEARCH_USE'], obligationsRef: 'fixture-obligations',
    })),
  }
  const input = { manifest, archiveFiles, target: 'RESEARCH', review } as const

  it('requires trusted exact archive and full file permission coverage for controlled research', () => {
    expect(EXTERNAL_MATRIX_SOURCES.OMIB.currentDisposition).toBe('RIGHTS_REVIEW_REQUIRED')
    expect(() => admitExternalMatrixArchive({ ...input, review: undefined })).toThrow(/rights review required/)
    expect(admitExternalMatrixArchive(input)).toMatchObject({
      usage: 'RESEARCH_ONLY', manifestHash: review.manifestHash,
      modificationAuthorizedByAdmission: false, distributionAuthorizedByAdmission: false,
    })
    expect(() => admitExternalMatrixArchive({ ...input, target: 'PRODUCTION' })).toThrow(/scope/)
    expect(() => admitExternalMatrixArchive({ ...input, manifest: { ...manifest, source: 'ICAR' } })).toThrow(/scope/)
    expect(() => admitExternalMatrixArchive({ ...input, manifest: { ...manifest, archiveVersion: 'changed' } })).toThrow(/rights review/)
    expect(() => admitExternalMatrixArchive({ ...input, archiveFiles: archiveFiles.slice(1) })).toThrow(/coverage/)
    const altered = archiveFiles.map((file, index) => index ? file : { ...file, bytes: Buffer.from('changed') })
    expect(() => admitExternalMatrixArchive({ ...input, archiveFiles: altered })).toThrow(/bytes or permissions/)
    expect(() => admitExternalMatrixArchive({ ...input, archiveFiles: [...archiveFiles, archiveFiles[0]] })).toThrow(/duplicate/)
  })
})
