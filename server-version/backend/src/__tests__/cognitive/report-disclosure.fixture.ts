import { compileEffectiveDisclosure } from '../../modules/scale/policy/disclosure'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { freezeCognitiveResultReports } from '../../modules/cognitive/v2/report'
import { parseCognitiveResultSnapshot } from '../../modules/cognitive/v2/result-snapshot'

export const declaredResultAudiences = ['teacher', 'respondent'] as const

export function declaredCognitiveResult(visibleTo: typeof declaredResultAudiences[number]) {
  const identity = {
    testType: 'reaction', configVersion: 'declared-r1', engineVersion: '1.0.0', scoringVersion: '1.1.0',
    protocolSignature: 'a'.repeat(64), profile: 'standard' as const,
  }
  const task = getCognitiveV2TaskDefinition(identity.testType, identity.engineVersion, identity.scoringVersion)!
  const effectiveDisclosure = compileEffectiveDisclosure(undefined, {
    schemaVersion: 1, policyVersion: 'declared-r1', unknownAudience: 'DENY',
    audiences: { [visibleTo]: {
      numericScores: true, references: true, scoreDerivedLabels: true, individualInterpretations: true, educationalContent: true, artwork: false,
    } },
  }, undefined)
  const metrics = { medianRtMs: 321, validTrialCount: 20 }
  const quality = { state: 'interpretable' as const, flags: {}, reasons: [] }
  const reports = freezeCognitiveResultReports({
    ...identity,
    participantPresentation: {
      ...identity,
      schemaVersion: 1, presentationVersion: 'declared-r1', title: '冻结认知报告',
      metrics: {}, hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: '仅供本次任务参考。',
      suppressTips: false, practicalTips: ['练习建议'], protocols: {},
      declaredRelease: { introduction: '冻结报告前言', effectiveDisclosure },
    },
    definition: task.report,
    metrics,
    score: { metrics, quality, audit: { trialCount: 20, scorerVersion: identity.scoringVersion } },
    metricDefinitions: task.metrics,
    qualityDefinitions: task.quality,
  }, [{ metricKey: 'medianRtMs', label: '冻结参考' }])
  return parseCognitiveResultSnapshot({
    ...identity, ...reports, schemaVersion: 1, completedAt: '2026-11-29T12:00:00.000Z',
    metrics, quality, assessmentContext: null,
  })
}
