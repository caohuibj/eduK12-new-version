import type { RunResourcePolicy } from '../assessment-run/resourceAuthority'

export const rehearsalPrefix = 'student-development-rehearsal:'
export function studentDevelopmentRehearsalAvailable() {
  if (process.env.NODE_ENV !== 'test' || process.env.STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL !== 'true') return false
  let url: URL
  try { url = new URL(process.env.DATABASE_URL ?? '') } catch { return false }
  const named = /(?:test|ci)/i.test(url.pathname) || (process.env.CI === 'true' && url.pathname === '/ptool')
  return ['127.0.0.1', 'localhost'].includes(url.hostname) && named
}

export function isSchoolProfessionalRehearsal(policy?: RunResourcePolicy) {
  return Boolean(policy?.family === 'BUNDLE' && policy.key.startsWith(rehearsalPrefix)
    && policy.subjectRoles[0] === 'CLIENT' && policy.respondentRoles[0] === 'COUNSELOR'
    && policy.relationshipKinds[0] === 'COUNSELOR_CLIENT' && studentDevelopmentRehearsalAvailable())
}
