import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  claim: vi.fn(),
  expire: vi.fn(),
  processJob: vi.fn(),
  resourceDecision: vi.fn(),
}))

vi.mock('../../config/assessmentReports', () => ({
  assessmentReportConfig: () => ({
    enabled: true,
    bundleWorkerConcurrency: 2,
    pollMs: 50,
    bundleIdleMaxPollMs: 4000,
    leaseMs: 30_000,
  }),
}))
vi.mock('../../modules/bundle-product/analysis-lease', () => ({
  claimBundleAnalyses: h.claim,
  expireExhaustedBundleLeases: h.expire,
}))
vi.mock('../../modules/bundle-product/analysis', () => ({
  processClaimedBundleAnalysis: h.processJob,
}))
vi.mock('../../services/assessmentResourceProtection', () => ({
  reportResourceClaimDecision: h.resourceDecision,
}))
vi.mock('../../utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

let worker: typeof import('../../workers/bundleAnalysisWorker') | undefined
const flush = async () => {
  await vi.dynamicImportSettled()
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  for (const mock of Object.values(h)) mock.mockReset()
  h.resourceDecision.mockReturnValue({ mode: 'normal', limit: 2, delayMs: 0, reason: null })
  h.expire.mockResolvedValue(undefined)
  h.claim.mockResolvedValue([])
  h.processJob.mockResolvedValue(undefined)
  worker = await import('../../workers/bundleAnalysisWorker')
})

afterEach(async () => {
  const stopped = worker?.stopBundleAnalysisWorker(1000)
  await flush()
  await vi.advanceTimersByTimeAsync(1000)
  await stopped
  vi.useRealTimers()
})

describe('bundleAnalysisWorker idle backoff and burst refill', () => {
  it('backs off consecutive empty polls exponentially up to bundleIdleMaxPollMs and stops cleanly', async () => {
    worker!.startBundleAnalysisWorker()
    // Initial schedule waits 500ms before first poll
    await vi.advanceTimersByTimeAsync(499); expect(h.claim).toHaveBeenCalledTimes(0)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(1)
    // 1st empty poll -> 500ms
    await vi.advanceTimersByTimeAsync(499); expect(h.claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(2)
    // 2nd empty poll -> 1000ms
    await vi.advanceTimersByTimeAsync(999); expect(h.claim).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(3)
    // 3rd empty poll -> 2000ms
    await vi.advanceTimersByTimeAsync(1999); expect(h.claim).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(4)
    // 4th+ empty poll -> capped at 4000ms
    await vi.advanceTimersByTimeAsync(3999); expect(h.claim).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(5)

    await worker!.stopBundleAnalysisWorker(1000)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.claim).toHaveBeenCalledTimes(5)
  })

  it('resets backoff immediately and uses fast 50ms follow-up when a full batch is claimed', async () => {
    worker!.startBundleAnalysisWorker()
    await vi.advanceTimersByTimeAsync(500); await flush() // 1st empty -> 500ms
    await vi.advanceTimersByTimeAsync(500); await flush() // 2nd empty -> 1000ms
    expect(h.claim).toHaveBeenCalledTimes(2)

    h.claim
      .mockResolvedValueOnce([{ id: 'b-1' }, { id: 'b-2' }])
      .mockResolvedValue([])
    await vi.advanceTimersByTimeAsync(1000); await flush()
    expect(h.claim).toHaveBeenCalledTimes(3)
    expect(h.processJob).toHaveBeenCalledTimes(2)

    // Full batch claimed -> fast 50ms follow-up
    await vi.advanceTimersByTimeAsync(49); expect(h.claim).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(4)
    // Next empty poll starts fresh at 500ms (not 2000ms)
    await vi.advanceTimersByTimeAsync(499); expect(h.claim).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(1); await flush(); expect(h.claim).toHaveBeenCalledTimes(5)
  })
})
