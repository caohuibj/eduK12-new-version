import { configuredInteger } from '../services/boundedAdmissionGate'

export const assessmentReportConfig = (env: NodeJS.ProcessEnv = process.env) => {
  const enabled = env.ASSESSMENT_REPORT_ASYNC_ENABLED ?? 'false'
  if (!['true', 'false'].includes(enabled)) throw new Error('ASSESSMENT_REPORT_ASYNC_ENABLED must be true or false')
  const whole = env.ASSESSMENT_WHOLE_SUBMIT_ENABLED ?? 'false'
  if (!['true', 'false'].includes(whole)) throw new Error('ASSESSMENT_WHOLE_SUBMIT_ENABLED must be true or false')
  const integer = (key: string, fallback: number) => {
    if (env === process.env) return configuredInteger(key, fallback)
    const value = Number(env[key] ?? fallback)
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${key} must be a positive integer`)
    return value
  }
  return {
    enabled: enabled === 'true',
    wholeSubmitEnabled: whole === 'true',
    courseIds: new Set((env.ASSESSMENT_REPORT_ASYNC_COURSE_IDS ?? '').split(',').map(value => value.trim()).filter(Boolean)),
    maxPending: integer('ASSESSMENT_REPORT_MAX_PENDING', 200),
    workerConcurrency: integer('ASSESSMENT_REPORT_WORKER_CONCURRENCY', 12),
    bundleWorkerConcurrency: integer('BUNDLE_ANALYSIS_WORKER_CONCURRENCY', 4),
    pollMs: integer('ASSESSMENT_REPORT_POLL_MS', 500),
    idleMaxPollMs: integer('ASSESSMENT_REPORT_IDLE_MAX_POLL_MS', 1500),
    bundleIdleMaxPollMs: integer('BUNDLE_ANALYSIS_IDLE_MAX_POLL_MS', 4000),
    leaseMs: integer('ASSESSMENT_REPORT_LEASE_MS', 30_000),
    maxAttempts: integer('ASSESSMENT_REPORT_MAX_ATTEMPTS', 8),
    maxReportBytes: integer('ASSESSMENT_REPORT_MAX_BYTES', 2 * 1024 * 1024),
    wholeRequestContextReuseEnabled: env.ASSESSMENT_WHOLE_REQUEST_CONTEXT_REUSE_ENABLED !== 'false',
    snapshotBatchEnabled: env.ASSESSMENT_REPORT_SNAPSHOT_BATCH_ENABLED !== 'false',
    narrowLoadEnabled: env.ASSESSMENT_REPORT_NARROW_LOAD_ENABLED !== 'false',
  }
}

type AsyncReportIdentity = EducationWholeIdentity & { deliveryCourseId?: string | null }
const acceptsAsyncAdmission = (parent: AsyncReportIdentity, config: ReturnType<typeof assessmentReportConfig>): boolean => (
  config.enabled && parent.runtimeGeneration === 'UNIFIED_V1'
  && parent.deliveryMode === 'FINAL_ONLY' && !parent.assignmentRef
  && !parent.compositeAssessment?.reportPackageKey && !parent.compositeAssessment?.analysisProtocolKey
  && (config.courseIds.size === 0 || Boolean(parent.deliveryCourseId && config.courseIds.has(parent.deliveryCourseId)))
)

export const acceptsAsyncCompositeReport = (parent: AsyncReportIdentity, env: NodeJS.ProcessEnv = process.env): boolean => {
  const config = assessmentReportConfig(env)
  return parent.compositeAssessment?.productKind === 'QUESTIONNAIRE' && acceptsAsyncAdmission(parent, config)
}

/** Whole delivery verifies that the actual frozen Bundle has only Scale and Form slots. */
export const acceptsBundleWholeAdmission = (parent: AsyncReportIdentity,
  env: NodeJS.ProcessEnv = process.env): boolean => {
  const config = assessmentReportConfig(env)
  return config.wholeSubmitEnabled && parent.compositeAssessment?.productKind === 'ASSESSMENT_BUNDLE'
    && acceptsAsyncAdmission(parent, config)
}

type EducationWholeIdentity = {
  runtimeGeneration?: string | null
  deliveryMode?: string
  assignmentRef?: string | null
  compositeAssessment?: { productKind?: string; reportPackageKey?: string | null; analysisProtocolKey?: string | null }
}

/** Persisted School/Teacher identity. Independent of the admission flags so a
 * receipt already accepted stays an education materialization if those flags
 * are later turned off. */
export const isEducationWholeAttempt = (parent: EducationWholeIdentity): boolean => (
  parent.runtimeGeneration === 'UNIFIED_V1'
  && parent.deliveryMode === 'FINAL_ONLY'
  && typeof parent.assignmentRef === 'string' && parent.assignmentRef.length > 0
  && parent.compositeAssessment?.productKind === 'ORGANIZATION_RESOURCE'
  && !parent.compositeAssessment.reportPackageKey && !parent.compositeAssessment.analysisProtocolKey
)

/** New education whole admission. Existing receipts use isEducationWholeAttempt. */
export const acceptsEducationWholeMaterialization = (parent: EducationWholeIdentity, env: NodeJS.ProcessEnv = process.env): boolean => {
  const config = assessmentReportConfig(env)
  return config.enabled && config.wholeSubmitEnabled && isEducationWholeAttempt(parent)
}
