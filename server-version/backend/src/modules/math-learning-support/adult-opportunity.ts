export interface MathSupportOpportunityBinding {
  contextSlotKey: string
  itemId: string
  skipValue: string | number
  limited?: { itemId: string; value: string }
}

export function mathSupportOpportunityBinding(contextSlotKey: string): MathSupportOpportunityBinding {
  if (contextSlotKey === 'math_teacher_class_context') {
    return { contextSlotKey, itemId: contextSlotKey + ':recent_math_lessons', skipValue: 0,
      limited: { itemId: contextSlotKey + ':teaching_duration', value: 'under_2w' } }
  }
  if (!['math_parent_context', 'math_teacher_student_context'].includes(contextSlotKey)) {
    throw new Error('MATH_SUPPORT_FORM_SCOPE_MISMATCH')
  }
  const itemId = contextSlotKey + ':observed_math_occasions'
  return { contextSlotKey, itemId, skipValue: 'zero', limited: { itemId, value: 'one' } }
}

export function readMathSupportOpportunity(binding: MathSupportOpportunityBinding, values: Record<string, unknown>) {
  const observed = values[binding.itemId]
  if (observed === binding.skipValue) return 'SKIPPED_NO_OPPORTUNITY' as const
  if (binding.limited && values[binding.limited.itemId] === binding.limited.value) return 'CONTEXT_LIMITED' as const
  return typeof observed === 'number' || observed === 'two_to_four' || observed === 'five_plus' ? 'OBSERVED' as const : 'UNCONFIRMED' as const
}
