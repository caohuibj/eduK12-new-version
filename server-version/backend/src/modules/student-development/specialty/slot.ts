import type { StudentDevelopmentSelection, StudentDevelopmentSlot } from '../plans'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { specialtyConfig, specialtyIdentities, type SpecialtyTask } from './identity'

export function plannedSpecialtyConfig(declaration: StudentDevelopmentSlot, band: StudentDevelopmentSelection['band'], form: 'A' | 'B') {
  const { logicalTool, phase, mode, administration } = declaration
  if (!Object.prototype.hasOwnProperty.call(specialtyIdentities, logicalTool)) return
  const task = logicalTool as SpecialtyTask
  const fail = () => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }
  if (task === 'G04') {
    if (administration !== 'student') return fail()
    const match = /^(initial|delay)_([SN])$/.exec(phase)
    if (!match) return fail()
    return specialtyConfig({ task, band, form, domain: match[2] as 'S' | 'N', visit: match[1] === 'initial' ? 'INITIAL' : 'DELAY' })
  }
  if (phase !== 'domain' || (task === 'G06' ? administration !== 'student' : administration !== 'school_proctor')) return fail()
  if (task === 'G05') return mode === 'standard' ? specialtyConfig({ task, band, form, mode }) : fail()
  return specialtyConfig({ task, band, form, mode })
}
