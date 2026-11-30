import { isLoopbackSurveyDevelopment } from './development-entry'
import { TRAINING_HOST } from '../training/context'
import { SURVEY_HOST, SURVEY_LEGACY_HOST } from '../survey/context'
import { SCHOOL_HOST } from '../school/context'
import { HUITEACHER_HOST } from '../huiteacher/context'
import { isManagementPath } from '../admin/accountView'
import { entryPaths, type AdminEntry } from '../admin/authority'

export const ADMIN_ORIGIN = 'https://admin.eduk12.top'
export const SURVEY_ADMIN_PATH = entryPaths.SURVEY
const surveyOrigins = [`https://${SURVEY_HOST}`, `https://${SURVEY_LEGACY_HOST}`]
type ProductOrigins = { admin: string; training: string; survey: string; school: string; teacher: string }
const productEnrollmentPath = '/admin/security/setup'
const enrollmentProducts: Record<AdminEntry, Exclude<keyof ProductOrigins, 'admin'>> = {
  TRAINING: 'training',
  SURVEY: 'survey',
  HUISCHOOL: 'school',
  HUITEACHER: 'teacher',
}
const currentOrigin = () => typeof window === 'undefined' ? '' : window.location.origin

/** Presentation links only. Never infer authorization, trust arbitrary Host values,
 * or copy cookies/credentials between product origins. */
export function productOrigins(origin = currentOrigin(), development = import.meta.env.DEV): ProductOrigins | null {
  try {
    const url = new URL(origin)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) return null
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (url.origin === ADMIN_ORIGIN || [TRAINING_HOST, SURVEY_HOST, SURVEY_LEGACY_HOST, SCHOOL_HOST, HUITEACHER_HOST].includes(host))
      return { admin: ADMIN_ORIGIN, training: `https://${TRAINING_HOST}`, survey: `https://${SURVEY_HOST}`, school: `https://${SCHOOL_HOST}`, teacher: `https://${HUITEACHER_HOST}` }
    if (development && ['localhost', '127.0.0.1', 'training.localhost', 'survey.localhost', 'school.localhost', 'teacher.localhost'].includes(host)) {
      const suffix = url.port ? `:${url.port}` : ''
      return {
        admin: `${url.protocol}//${host === '127.0.0.1' ? host : 'localhost'}${suffix}`,
        training: `${url.protocol}//training.localhost${suffix}`,
        survey: isLoopbackSurveyDevelopment(host, development) ? url.origin : `${url.protocol}//survey.localhost${suffix}`,
        school: `${url.protocol}//school.localhost${suffix}`,
        teacher: `${url.protocol}//teacher.localhost${suffix}`,
      }
    }
  } catch { /* Unsupported origins must not silently send a local capability to production. */ }
  return null
}
function adminEnrollmentPath(entry: AdminEntry, activate: boolean) {
  const params = new URLSearchParams({ returnTo: entryPaths[entry] })
  if (activate) params.set('activate', '1')
  return '/admin/security/enroll?' + params
}

export function entryAdminEnrollmentUrl(entry: AdminEntry, activate: boolean, origin?: string, development?: boolean): string {
  const origins = productOrigins(origin, development)
  const productOrigin = origins?.[enrollmentProducts[entry]]
  if (productOrigin && productOrigin !== origins?.admin) {
    return productOrigin + productEnrollmentPath + (activate ? '?activate=1' : '')
  }
  return (origins?.admin ?? '') + adminEnrollmentPath(entry, activate)
}

/** The product landing URL carries presentation context. Authentication starts
 * on the fixed management origin, using no credential or caller-supplied return URL. */
export function entryAdminEnrollmentRedirect(pathname: string, search: string, origin = currentOrigin(), development?: boolean): string | null {
  if (pathname !== productEnrollmentPath) return null
  const origins = productOrigins(origin, development)
  if (!origins || origin === origins.admin) return null
  const entry = origin === `https://${SURVEY_LEGACY_HOST}` ? 'SURVEY'
    : (Object.keys(enrollmentProducts) as AdminEntry[]).find(key => origins[enrollmentProducts[key]] === origin)
  return entry ? origins.admin + adminEnrollmentPath(entry, new URLSearchParams(search).get('activate') === '1') : null
}

export function adminWorkspaceRedirect(pathname: string, suffix: string, origin = currentOrigin()): string | null {
  if (origin !== 'https://eduk12.top' && origin !== `https://${TRAINING_HOST}`) return null
  return isManagementPath(pathname) ? ADMIN_ORIGIN + pathname + suffix : null
}

export function entryAdminLoginUrl(entry: AdminEntry, origin?: string, development?: boolean): string | null {
  const origins = productOrigins(origin, development)
  return origins ? `${origins.admin}/admin/login?returnTo=${encodeURIComponent(entryPaths[entry])}` : null
}
export function surveyAdminLoginUrl(origin?: string, development?: boolean): string | null {
  return entryAdminLoginUrl('SURVEY', origin, development)
}
/** Cross-entry presentation link from another product into the School login. */
export function schoolEntryLoginUrl(origin?: string, development?: boolean): string | null {
  const origins = productOrigins(origin, development)
  return origins ? `${origins.school}/login` : null
}
export function surveyInvitationUrl(kind: 'claim' | 'reset-password' | 'rebind-mfa', token: string, origin?: string, development?: boolean): string | null {
  const origins = productOrigins(origin, development)
  return origins && token ? `${origins.survey}/${kind}#token=${encodeURIComponent(token)}` : null
}

/** Accept both official production URLs during the hostname transition. */
export function surveyRecruitmentUrl(value: string, origin?: string, development?: boolean): string | null {
  const origins = productOrigins(origin, development)
  if (!origins) return null
  try {
    const url = new URL(value)
    if (!surveyOrigins.includes(url.origin) || url.username || url.password || url.search ||
      !/^\/r\/[a-zA-Z0-9_-]+$/.test(url.pathname) || !/^#entry=[a-zA-Z0-9_-]+$/.test(url.hash)) return null
    return origins.survey + url.pathname + url.hash
  } catch { return null }
}
