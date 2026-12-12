import { assessmentReportConfig } from '../config/assessmentReports'
import { claimBundleAnalyses, expireExhaustedBundleLeases } from '../modules/bundle-product/analysis-lease'
import { reportResourceClaimDecision } from '../services/assessmentResourceProtection'
import { logger } from '../utils/logger'

let stopped = true
let timer: ReturnType<typeof setTimeout> | undefined
let batch: Promise<void> | undefined
let active = 0
let lastReap = 0
let consecutiveEmptyPolls = 0

export const activeBundleAnalysisJobs = () => active

async function runBatch(): Promise<{ claimed: number; limit: number; throttled?: boolean; delayMs?: number }> {
  const config = assessmentReportConfig()
  const decision = reportResourceClaimDecision(config.bundleWorkerConcurrency)
  const limit = Math.min(decision.limit, config.bundleWorkerConcurrency)
  if (!limit || decision.delayMs > 0) return { claimed: 0, limit: 0, throttled: true, delayMs: decision.delayMs }
  if (Date.now() - lastReap >= config.leaseMs) {
    await expireExhaustedBundleLeases()
    lastReap = Date.now()
  }
  if (stopped) return { claimed: 0, limit }
  const jobs = await claimBundleAnalyses(limit)
  if (!jobs.length) return { claimed: 0, limit }
  active += jobs.length
  let processClaimedBundleAnalysis: typeof import('../modules/bundle-product/analysis').processClaimedBundleAnalysis
  try {
    ({ processClaimedBundleAnalysis } = await import('../modules/bundle-product/analysis'))
  } catch (error) {
    active = Math.max(0, active - jobs.length)
    throw error
  }
  await Promise.all(jobs.map(async job => {
    try { await processClaimedBundleAnalysis(job, true) }
    catch { logger.warn('Bundle analysis will recover from its lease', { analysisId: job.id }) }
    finally { active = Math.max(0, active - 1) }
  }))
  return { claimed: jobs.length, limit }
}

const nextIdleDelayMs = (config: ReturnType<typeof assessmentReportConfig>): number => {
  consecutiveEmptyPolls = Math.min(consecutiveEmptyPolls + 1, 10)
  const baseIdleMs = Math.max(500, config.pollMs)
  const maxIdleMs = Math.max(baseIdleMs, config.bundleIdleMaxPollMs ?? 4000)
  return Math.min(maxIdleMs, baseIdleMs * (2 ** (consecutiveEmptyPolls - 1)))
}

function schedule(delayMs?: number) {
  if (stopped) return
  const config = assessmentReportConfig()
  const nextDelay = delayMs ?? Math.max(500, config.pollMs)
  timer = setTimeout(() => {
    let followUpDelay: number | undefined
    batch = runBatch()
      .then(({ claimed, limit, throttled, delayMs: resourceDelayMs }) => {
        const currentConfig = assessmentReportConfig()
        if (claimed > 0) {
          consecutiveEmptyPolls = 0
          followUpDelay = limit > 0 && claimed >= limit
            ? Math.min(50, currentConfig.pollMs)
            : Math.max(500, currentConfig.pollMs)
        } else if (throttled) {
          consecutiveEmptyPolls = 0
          followUpDelay = Math.max(500, resourceDelayMs ?? currentConfig.pollMs)
        } else {
          followUpDelay = nextIdleDelayMs(currentConfig)
        }
      })
      .catch(() => {
        logger.warn('Unable to claim pending Bundle analyses')
        followUpDelay = nextIdleDelayMs(assessmentReportConfig())
      })
      .finally(() => { schedule(followUpDelay) })
  }, nextDelay)
  timer.unref()
}

export function startBundleAnalysisWorker() {
  if (!stopped || !assessmentReportConfig().enabled) return
  stopped = false
  consecutiveEmptyPolls = 0
  schedule()
}

export async function stopBundleAnalysisWorker(timeoutMs = 15_000): Promise<void> {
  stopped = true
  consecutiveEmptyPolls = 0
  clearTimeout(timer)
  timer = undefined
  if (!batch) return
  await Promise.race([
    batch.catch(() => undefined),
    new Promise<void>(resolve => {
      const deadline = setTimeout(resolve, timeoutMs)
      deadline.unref()
    }),
  ])
}
