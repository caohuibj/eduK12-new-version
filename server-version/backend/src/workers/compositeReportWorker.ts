import { isScaleSubmissionKeyConflictError, REPORT_SUBMISSION_KEY_CONFLICT } from '../modules/scale/scale-final-submit-conflict'
import { reportResourceClaimDecision } from '../services/assessmentResourceProtection'
import { reportClaimDecision, reportPriorityClaimed, startReportClaimPriority, stopReportClaimPriority } from '../services/wholeSubmissionPriority'
import { publishReportReady } from '../services/reportReadyNotifications'
import { withAssessmentReportTimeline, markAssessmentTimeline, traceAssessmentPhase } from '../services/runtimeObservability'
import { recordReportQueueEvent, reportQueueObsEnabled, sampleReportQueuePending } from '../services/reportQueueObservability'
import type { CompositeReportJob } from '@prisma/client'
import { prisma } from '../config/database'
import { assessmentReportConfig, isEducationWholeAttempt } from '../config/assessmentReports'
import { encryptUnifiedRuntimePayload } from '../modules/assessment-runtime/security'
import { logger } from '../utils/logger'
import { isInstrumentFinalSubmitError } from '../services/instrumentFinalSubmit'
import { isQuestionnaireCompletionAdmissionBusyError, isTransientCompletionDatabaseError } from '../services/questionnaireCompletionAdmission'
import {
  assertReportJobIdentity,
  claimCompositeReportJob,
  returnUnstartedCompositeReportJob,
  finishCompositeReportJob,
  REPORT_PARENT_SELECT,
  renewCompositeReportLease,
  type ReportJobOutcome,
} from '../modules/assessment-runtime/report-outbox.service'

let stopped = true
let timer: ReturnType<typeof setTimeout> | null = null
const active = new Set<Promise<void>>()

/** This processor never accepts answers, changes scoring rules or opens HTTP. */
export const processCompositeReportJob = async (job: CompositeReportJob): Promise<void> => withAssessmentReportTimeline(job, async () => {
  const generationStartMs = Date.now()
  if (reportQueueObsEnabled()) recordReportQueueEvent({ kind: 'generation_start', attemptId: job.attemptId, jobId: job.id, startMs: generationStartMs })
  const settings = assessmentReportConfig()
  const heartbeat = setInterval(() => {
    void renewCompositeReportLease(job).catch(error => logger.warn('Report lease renewal failed', { jobId: job.id, error: String(error) }))
  }, Math.max(10, Math.floor(settings.leaseMs / 3)))
  heartbeat.unref()
  let outcome: ReportJobOutcome
  let completionOnly = false
  let receiptOnly = false
  let educationWhole = false
  try {
    const wholeService = await traceAssessmentPhase('report.whole_module_import', () => import('../modules/composite/whole-questionnaire.service'))
    let reportContext: import('../modules/composite/whole-questionnaire.service').WholeQuestionnaireReportContext | undefined
    const whole = await traceAssessmentPhase('report.units_and_snapshot_persistence',
      () => wholeService.processWholeQuestionnaireAnswers(job, process.env.ASSESSMENT_REPORT_CONTEXT_REUSE_ENABLED !== 'false'
        ? context => { reportContext = context } : undefined))
    const committed = reportContext?.committed
    const committedParent = committed && committed.submissionId === job.wholeSubmissionId
      && committed.leaseToken === job.leaseToken && committed.parent.compositeAssessment.productKind !== 'ASSESSMENT_BUNDLE'
      ? committed.parent : undefined
    const parent = committedParent ?? await prisma.compositeAssessmentAttempt.findUnique({ where: { id: job.attemptId }, select: { ...REPORT_PARENT_SELECT, startedAt: true, completedItems: true,
      frozenActiveSlotSetEncrypted: true, contextSnapshotEncrypted: true, compiledBundleRuntimeHash: true } })
    if (!parent || parent.status === 'ABANDONED') outcome = { kind: 'cancelled' }
    else {
      assertReportJobIdentity(parent, { attemptEpoch: job.attemptEpoch, slotSetHash: job.slotSetHash, contextHash: job.contextHash })
      const { finalizeCompositeAttemptIfReady, materializeCompositeQuestionnaireReport } = await traceAssessmentPhase('report.aggregate_module_import', () => import('../modules/composite/composite.service'))
      const result = await traceAssessmentPhase('report.aggregate_finalize', () => finalizeCompositeAttemptIfReady(job.attemptId, {
        preloadedParent: parent, committedGraph: committedParent,
        reportJob: { attemptEpoch: job.attemptEpoch, slotSetHash: job.slotSetHash, contextHash: job.contextHash },
      }))
      if (whole && result?.status !== 'COMPLETED') throw new Error('WHOLE_QUESTIONNAIRE_CANONICAL_NOT_COMPLETE')
      receiptOnly = parent.receiptOnly === true
      educationWhole = isEducationWholeAttempt(parent)
      completionOnly = receiptOnly || educationWhole
      if (result?.status !== 'COMPLETED') outcome = { kind: 'waiting' }
      else if (completionOnly) {
        const aggregateInputHash = result.aggregateInputHash ?? parent.aggregateInputHash
        if (!aggregateInputHash) throw new Error('WHOLE_AGGREGATE_HASH_MISSING')
        const fallbackStub = {
          schemaVersion: 1,
          kind: parent.receiptOnly ? 'WHOLE_RECEIPT_MATERIALIZED' : 'EDUCATION_WHOLE_MATERIALIZED',
          attemptId: job.attemptId,
          aggregateInputHash,
        }
        let reportEncrypted: string | null = null
        if (educationWhole && !receiptOnly && process.env.EDUCATION_FEEDBACK_PREMATERIALIZE_ENABLED !== 'false') {
          try {
            const { materializeEducationWholeFeedbackForWorker } = await import('../modules/reporting/education-ordinary-declared-feedback')
            const preMaterialized = await traceAssessmentPhase('report.education_feedback_materialize', () =>
              materializeEducationWholeFeedbackForWorker(prisma, {
                attemptId: job.attemptId,
                attemptEpoch: job.attemptEpoch,
                aggregateInputHash,
                preloaded: {
                  children: committedParent?.scaleAssessments,
                  committedUnits: committedParent?.committedScaleUnits,
                  runtimes: reportContext?.units,
                },
              }),
            )
            if (preMaterialized) {
              const candidate = encryptUnifiedRuntimePayload(preMaterialized)
              if (Buffer.byteLength(candidate, 'utf8') <= settings.maxReportBytes) {
                reportEncrypted = candidate
              } else {
                logger.warn('Education feedback pre-materialization exceeded maxReportBytes; falling back to stub', {
                  jobId: job.id,
                  attemptId: job.attemptId,
                  bytes: Buffer.byteLength(candidate, 'utf8'),
                  maxReportBytes: settings.maxReportBytes,
                })
              }
            }
          } catch (error) {
            logger.warn('Education feedback pre-materialization skipped; GET /feedback retains live fallback', {
              jobId: job.id,
              attemptId: job.attemptId,
              error: String(error),
            })
          }
        }
        outcome = {
          kind: 'ready',
          aggregateInputHash,
          reportEncrypted: reportEncrypted ?? encryptUnifiedRuntimePayload(fallbackStub),
        }
      }
      else outcome = { kind: 'ready', ...await traceAssessmentPhase('report.aggregate_materialize', () => materializeCompositeQuestionnaireReport(job.attemptId, {
        attemptEpoch: job.attemptEpoch, slotSetHash: job.slotSetHash, contextHash: job.contextHash,
      }, reportContext, committedParent && result.aggregateInputHash && result.totalTime !== undefined
        ? { ...committedParent, status: 'COMPLETED', progress: 100, completedAt: result.completedAt, taskSatisfaction:'taskSatisfaction' in result ? result.taskSatisfaction : committedParent.taskSatisfaction,
            aggregateInputHash: result.aggregateInputHash, totalTime: result.totalTime } : undefined)) }
    }
  } catch (error) {
    const stale = isInstrumentFinalSubmitError(error) && error.code === 'STALE_ATTEMPT'
    const capacity = isQuestionnaireCompletionAdmissionBusyError(error) || isTransientCompletionDatabaseError(error)
    // Technical failures have bounded automatic retries. A failed report keeps
    // its durable receipt and can be explicitly requeued after diagnosis; it
    // never asks the participant to resubmit answers.
    outcome = isScaleSubmissionKeyConflictError(error) ? { kind: 'failed', errorCode: REPORT_SUBMISSION_KEY_CONFLICT }
      : stale ? { kind: 'cancelled' }
      : job.attemptCount < settings.maxAttempts
        ? { kind: 'retry', errorCode: capacity ? 'REPORT_BUSY' : 'REPORT_GENERATION_FAILED',
            delayMs: Math.min(30_000, 1_000 * 2 ** Math.min(job.attemptCount - 1, 5)) + Math.floor(Math.random() * 500) }
        : { kind: 'failed', errorCode: 'REPORT_GENERATION_FAILED' }
    logger.warn('Report generation deferred', { jobId: job.id, attempt: job.attemptCount,
      outcome: outcome.kind, code: isInstrumentFinalSubmitError(error) ? error.code : 'REPORT_GENERATION_FAILED' })
  } finally {
    clearInterval(heartbeat)
  }
  const published = await traceAssessmentPhase('report.outcome_commit_roundtrip', () => finishCompositeReportJob(job, outcome))
  if (reportQueueObsEnabled()) {
    recordReportQueueEvent({ kind: 'generation_end', attemptId: job.attemptId, jobId: job.id, startMs: generationStartMs, endMs: Date.now() })
    recordReportQueueEvent({ kind: 'ready_commit', attemptId: job.attemptId, jobId: job.id, outcomeKind: outcome.kind, published: Boolean(published) })
  }
  const notifyReady = !receiptOnly && (!educationWhole || process.env.ASSESSMENT_REPORT_READY_WAIT_ENABLED === 'true')
  if (published && outcome.kind === 'ready' && notifyReady) {
    markAssessmentTimeline('report.ready_commit_confirmed')
    if (job.wholeSubmissionId) void publishReportReady(job.attemptId, job.attemptEpoch)
  }
})

/** Load processor code at worker startup, before the first participant waits. */
export const prepareCompositeReportRuntime = async (): Promise<void> => {
  const started = process.hrtime.bigint()
  await Promise.all([
    import('../modules/composite/whole-questionnaire.service'),
    import('../modules/composite/composite.service'),
  ])
  logger.info('REPORT_RUNTIME_PREPARED ' + JSON.stringify({
    processId: process.pid, monotonicNs: process.hrtime.bigint().toString(), wallMs: Date.now(),
    durationMs: Number(process.hrtime.bigint() - started) / 1e6,
  }))
}

let pumping: Promise<void> | null = null
let wakeRequested = false
let pollTickCount = 0
let consecutiveEmptyPolls = 0
const scheduleTick = (delayMs: number): void => {
  if (stopped) return
  if (pumping) { if (delayMs === 0) wakeRequested = true; return }
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { timer = null; void tick() }, delayMs)
  timer.unref()
}
const pump = async (): Promise<void> => {
  const settings = assessmentReportConfig()
  let exhausted = false
  let claimedAny = false
  let priorityDelay = 0
  try {
    while (!stopped && active.size < settings.workerConcurrency) {
      const resources = reportResourceClaimDecision(settings.workerConcurrency)
      const resourceLimit = resources.reason === 'host_cpu'
        ? Math.min(1, settings.workerConcurrency)
        : resources.reason === 'memory_headroom'
          ? Math.min(2, settings.workerConcurrency)
          : resources.limit
      const resourceDelayMs = resources.reason === 'host_cpu' && active.size < resourceLimit ? 0 : resources.delayMs
      if (active.size >= resourceLimit || resourceDelayMs > 0) {
        priorityDelay = Math.max(50, resourceDelayMs)
        if (reportQueueObsEnabled()) {
          pollTickCount += 1
          recordReportQueueEvent({ kind: 'poll_tick', tick: pollTickCount, slotsBusy: active.size, concurrency: settings.workerConcurrency,
            claimQueryStartMs: null, claimQueryEndMs: null, rows: 0, empty: false, delayMs: priorityDelay, reason: 'priority' })
          void sampleReportQueuePending(active.size, settings.workerConcurrency)
        }
        break
      }
      const decision = reportClaimDecision(settings.workerConcurrency, active.size)
      if (active.size >= decision.limit || decision.delayMs > 0) {
        priorityDelay = Math.max(50, decision.delayMs)
        if (reportQueueObsEnabled()) {
          pollTickCount += 1
          recordReportQueueEvent({ kind: 'poll_tick', tick: pollTickCount, slotsBusy: active.size, concurrency: settings.workerConcurrency,
            claimQueryStartMs: null, claimQueryEndMs: null, rows: 0, empty: false, delayMs: priorityDelay, reason: 'priority' })
          void sampleReportQueuePending(active.size, settings.workerConcurrency)
        }
        break
      }
      const claimQueryStartMs = Date.now()
      const job = await claimCompositeReportJob()
      const claimQueryEndMs = Date.now()
      if (reportQueueObsEnabled()) {
        pollTickCount += 1
        recordReportQueueEvent({ kind: 'poll_tick', tick: pollTickCount, slotsBusy: active.size, concurrency: settings.workerConcurrency,
          claimQueryStartMs, claimQueryEndMs, rows: job ? 1 : 0, empty: !job, reason: job ? 'claimed' : 'exhausted' })
        void sampleReportQueuePending(active.size, settings.workerConcurrency)
      }
      if (!job) { exhausted = true; break }
      claimedAny = true
      consecutiveEmptyPolls = 0
      if (stopped) { await returnUnstartedCompositeReportJob(job); break }
      reportPriorityClaimed()
      const running = processCompositeReportJob(job)
        .catch(error => logger.error('Report worker operation failed; lease recovery remains enabled', { jobId: job.id, error: String(error) }))
        .finally(() => {
          active.delete(running)
          consecutiveEmptyPolls = 0
          if (reportQueueObsEnabled()) recordReportQueueEvent({ kind: 'slot_available', slotsBusy: active.size, concurrency: assessmentReportConfig().workerConcurrency })
          scheduleTick(0)
        })
      active.add(running)
    }
  } catch (error) {
    exhausted = true
    logger.warn('Report outbox poll failed; will retry', { error: String(error) })
    if (reportQueueObsEnabled()) {
      pollTickCount += 1
      recordReportQueueEvent({ kind: 'poll_tick', tick: pollTickCount, slotsBusy: active.size, concurrency: settings.workerConcurrency,
        rows: 0, empty: true, reason: 'error' })
    }
  } finally {
    // tick() clears the single-flight owner before scheduling the next pass.
    // Back off consecutive empty polls exponentially (100 -> 200 -> 400 -> 800 -> idleMaxPollMs)
    // so an idle worker avoids tens of millions of empty DB queries and native allocator growth,
    // while resetting immediately on any claimed or completed job.
    if (priorityDelay > 0) {
      consecutiveEmptyPolls = 0
      nextDelay = priorityDelay
    } else if (claimedAny) {
      consecutiveEmptyPolls = 0
      nextDelay = settings.pollMs
    } else if (exhausted) {
      consecutiveEmptyPolls = Math.min(consecutiveEmptyPolls + 1, 10)
      const baseIdleMs = Math.max(100, settings.pollMs)
      const maxIdleMs = Math.max(baseIdleMs, settings.idleMaxPollMs ?? 1500)
      nextDelay = Math.min(maxIdleMs, baseIdleMs * (2 ** (consecutiveEmptyPolls - 1)))
    } else {
      nextDelay = settings.pollMs
    }
    if (reportQueueObsEnabled() && !exhausted && !priorityDelay && active.size >= settings.workerConcurrency) {
      recordReportQueueEvent({ kind: 'poll_tick', tick: pollTickCount, slotsBusy: active.size, concurrency: settings.workerConcurrency,
        rows: 0, empty: false, delayMs: 0, reason: 'full' })
    }
  }
}
let nextDelay = 500
const tick = (): Promise<void> => {
  if (stopped) return Promise.resolve()
  if (pumping) return pumping
  wakeRequested = false
  pumping = pump().finally(() => {
    pumping = null
    if (stopped) return
    if (wakeRequested) scheduleTick(0)
    else if (active.size < assessmentReportConfig().workerConcurrency) scheduleTick(nextDelay)
    // A full worker is woken immediately by task completion, without polling.
  })
  return pumping
}

export const startCompositeReportWorker = (): void => {
  if (!stopped) return
  stopped = false
  consecutiveEmptyPolls = 0
  startReportClaimPriority()
  void tick()
}

export const stopCompositeReportWorker = async (timeoutMs: number): Promise<void> => {
  stopped = true
  consecutiveEmptyPolls = 0
  stopReportClaimPriority()
  if (timer) clearTimeout(timer)
  timer = null
  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      (async () => { if (pumping) await pumping; await Promise.allSettled([...active]) })(),
      new Promise<void>(resolve => { deadline = setTimeout(resolve, timeoutMs) }),
    ])
  } finally {
    if (deadline) clearTimeout(deadline)
  }
}

export const activeCompositeReportJobs = (): number => active.size
