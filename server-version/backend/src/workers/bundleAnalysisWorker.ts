import { assessmentReportConfig } from '../config/assessmentReports'
import { claimBundleAnalyses, expireExhaustedBundleLeases } from '../modules/bundle-product/analysis-lease'
import { reportResourceClaimDecision } from '../services/assessmentResourceProtection'
import { logger } from '../utils/logger'

let stopped = true
let timer: ReturnType<typeof setTimeout> | undefined
let batch: Promise<void> | undefined
let active = 0
let lastReap = 0

export const activeBundleAnalysisJobs = () => active

async function runBatch() {
  const config = assessmentReportConfig()
  const decision = reportResourceClaimDecision(config.bundleWorkerConcurrency)
  if (!decision.limit || decision.delayMs > 0) return
  if (Date.now() - lastReap >= config.leaseMs) {
    await expireExhaustedBundleLeases()
    lastReap = Date.now()
  }
  if (stopped) return
  const jobs = await claimBundleAnalyses(Math.min(decision.limit, config.bundleWorkerConcurrency))
  if (!jobs.length) return
  const { processClaimedBundleAnalysis } = await import('../modules/bundle-product/analysis')
  active = jobs.length
  await Promise.all(jobs.map(async job => {
    try { await processClaimedBundleAnalysis(job, true) }
    catch { logger.warn('Bundle analysis will recover from its lease', { analysisId: job.id }) }
    finally { active-- }
  }))
}

function schedule() {
  if (stopped) return
  timer = setTimeout(() => {
    batch = runBatch().catch(() => { logger.warn('Unable to claim pending Bundle analyses') }).finally(schedule)
  }, Math.max(500, assessmentReportConfig().pollMs))
  timer.unref()
}

export function startBundleAnalysisWorker() {
  if (!stopped || !assessmentReportConfig().enabled) return
  stopped = false
  schedule()
}

export function stopBundleAnalysisWorker() {
  stopped = true
  clearTimeout(timer)
  return batch
}
