import { StudentDevelopmentError, type StudentDevelopmentSlot } from '../plans'

const visits: Readonly<Record<string, readonly (readonly string[])[]>> = {
  G_A: [['stu_context_v1', 'G01', 'G02'], ['G03', 'stu_gifted_interest_v1', 'stu_opportunity_v1']],
  G_B: [['stu_context_v1', 'G01'], ['G02'], ['G03']],
}

/** Host-proctored visit boundaries reuse the whole-attempt checkpoint between slots. */
export function frozenReasoningVisits(planKey: string, slots: readonly (StudentDevelopmentSlot & { slotKey: string })[]) {
  if (planKey !== 'G_A' && planKey !== 'G_B') return
  const segments = visits[planKey]
  const ordered = segments.flat()
  if (ordered.length !== slots.length || ordered.some((tool, index) => slots[index].logicalTool !== tool)) {
    throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  }
  return segments.map((tools, index) => {
    const entries = slots.filter(slot => tools.includes(slot.logicalTool))
    const plannedSec = entries.reduce((sum, slot) => sum + slot.maxSec, 0)
    if (plannedSec > 30 * 60) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    return { visit: index + 1, slotKeys: entries.map(slot => slot.slotKey), plannedSec, ceilingSec: 30 * 60 }
  })
}
