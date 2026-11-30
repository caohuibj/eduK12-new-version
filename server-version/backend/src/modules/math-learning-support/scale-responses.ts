import { z } from 'zod'

export type MissingOption = { reason: string; label: string }
export type MathScaleDimension = { id: string; reportId: string; label: string; minimum: number; items: string[]; feedback: string[] }
const zeroToThree = z.number().int().min(0).max(3)

const missingValuePrefix = 'math-support:missing:'
export const mathSupportMissingResponseValue = (reason: string) => missingValuePrefix + reason

export type MathSupportFrozenScale = {
  sourceType: 'student' | 'adult'
  missing: Record<string, readonly MissingOption[]>
  dimensions: readonly MathScaleDimension[]
}

/** Read explicit choice markers only for this exact frozen material. Invalid markers are never turned into 0. */
export function numericalMathSupportScaleAnswers(
  material: MathSupportFrozenScale,
  answers: readonly { itemCode: string; responseValue: string | number }[],
) {
  const seen = new Set<string>()
  const usable: Array<{ itemCode: string; responseValue: number }> = []
  for (const { itemCode, responseValue } of answers) {
    const options = Object.prototype.hasOwnProperty.call(material.missing, itemCode) ? material.missing[itemCode] : null
    if (!options || seen.has(itemCode)) throw new Error('MATH_SUPPORT_SCALE_ANSWER_INVALID')
    seen.add(itemCode)
    if (typeof responseValue === 'string' && responseValue.startsWith(missingValuePrefix)) {
      if (!options.some(option => mathSupportMissingResponseValue(option.reason) === responseValue))
        throw new Error('MATH_SUPPORT_SCALE_ANSWER_INVALID')
      continue
    }
    const value = material.sourceType === 'student' && typeof responseValue === 'string' && /^[0-3]$/.test(responseValue)
      ? Number(responseValue) : responseValue
    usable.push({ itemCode, responseValue: zeroToThree.parse(value) })
  }
  return usable
}
