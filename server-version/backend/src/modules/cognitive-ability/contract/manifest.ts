import { ageMonthsAt } from '../../assessment-context/context'
import { retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'

export const cognitiveAbilityAgeBands = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] as const
export type CognitiveAbilityAgeBand = typeof cognitiveAbilityAgeBands[number]
export const cognitiveAbilityProductIds = ['ECAB', 'ENMR'] as const
export type CognitiveAbilityProductId = typeof cognitiveAbilityProductIds[number]
export const cognitiveAbilityTaskIds = [
  'T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10', 'T11', 'T12',
  'T13', 'T14', 'T15', 'T16', 'T17', 'T18', 'T19', 'T20', 'T21', 'T22', 'T23', 'T24',
  'R01', 'R02', 'R03',
] as const
export type CognitiveAbilityTaskId = typeof cognitiveAbilityTaskIds[number]
const ageLowerBounds = [48, 72, 108, 144, 180, 216, 360, 720] as const

export function cognitiveAbilityAgeBandForMonths(ageMonths: number): CognitiveAbilityAgeBand | null {
  if (!Number.isSafeInteger(ageMonths) || ageMonths < ageLowerBounds[0]) return null
  const index = ageLowerBounds.findIndex(bound => ageMonths < bound)
  return index < 0 ? 'A7' : cognitiveAbilityAgeBands[index - 1]
}

/** Existing month-precision age calculation. Freeze age, then discard the birth month here. */
export function resolveCognitiveAbilityAgeBand(birthYearMonth: string, assessmentDate: Date) {
  if (!Number.isFinite(assessmentDate.getTime())) throw new Error('Invalid assessment date')
  const ageMonths = ageMonthsAt(birthYearMonth, assessmentDate)
  const ageBand = cognitiveAbilityAgeBandForMonths(ageMonths)
  if (ageBand === null) throw new Error('Cognitive ability assessment starts at 48 months')
  return { ageMonths, ageBand }
}

export const cognitiveAbilityDomains = ['Gc', 'Gv', 'Gf', 'Gwm', 'Gs'] as const
export type CognitiveAbilityDomain = typeof cognitiveAbilityDomains[number]

const ecabDomains = {
  Gc: ['T01', 'T02', 'T03', 'T04'],
  Gv: ['T05', 'T06'],
  Gf: ['T07', 'T08', 'T09', 'T10', 'T11'],
  Gwm: ['T12', 'T13', 'T14', 'T15', 'T16', 'T17', 'T18'],
  Gs: ['T19', 'T20', 'T21', 'T22', 'T23'],
} as const satisfies Record<CognitiveAbilityDomain, readonly CognitiveAbilityTaskId[]>

const ecabCommonCore = {
  Gc: [['T01'], ['T02']],
  Gv: [['T05'], ['T06']],
  Gf: [['T07'], ['T08']],
  Gs: [['T19'], ['T20']],
} as const

/** Product blueprints point at native tasks from the existing registry when bound.
 * A declaration is authoring metadata and conveys no release or use authority.
 */
export const cognitiveAbilityProducts = retainImmutableCanonicalValue({
  ECAB: {
    productId: 'ECAB',
    batteryVersion: '1.0.0',
    name: '综合认知能力测评',
    initialStatus: 'DRAFT',
    domains: ecabDomains,
    supplementary: ['T24'],
    preschool: ['T05', 'T07', 'T12', 'T17', 'T02'],
    childCore: { ...ecabCommonCore, Gwm: [['T12', 'T13'], ['T17']] },
    adultCore: { ...ecabCommonCore, Gwm: [['T14'], ['T16']] },
    childShort: ['T02', 'T06', 'T07', 'T12', 'T20'],
    adultShort: ['T02', 'T06', 'T07', 'T14', 'T20'],
    extension: ['T03', 'T04', 'T09', 'T10', 'T11', 'T15', 'T18', 'T21', 'T22', 'T23', 'T24'],
    adultVisualExtension: ['T17', 'T18'],
  },
  ENMR: {
    productId: 'ENMR',
    batteryVersion: '1.0.0',
    name: '非言语矩阵推理测评',
    initialStatus: 'DRAFT',
    tasks: ['R01', 'R02', 'R03'],
    /** R03 is a separately authorized research adapter. R04 is an assembly method. */
    fixedFormLengths: { A0: 12, A1: 18, A2: 24, A3: 24, A4: 30, A5: 30, A6: 30, A7: 30 },
    highRangeLength: 24,
  },
} as const)

export function cognitiveAbilityProductSupportsTask(
  productId: CognitiveAbilityProductId, ageBand: CognitiveAbilityAgeBand, taskId: CognitiveAbilityTaskId,
): boolean {
  if (productId === 'ENMR') return (cognitiveAbilityProducts.ENMR.tasks as readonly string[]).includes(taskId)
  const ecab = cognitiveAbilityProducts.ECAB
  if (ageBand === 'A0') return (ecab.preschool as readonly string[]).includes(taskId)
  return ecab.supplementary.some(id => id === taskId) || cognitiveAbilityDomains.some(domain =>
    (ecab.domains[domain] as readonly string[]).includes(taskId))
}
