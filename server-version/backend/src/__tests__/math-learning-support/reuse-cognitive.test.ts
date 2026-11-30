import { expect, it } from 'vitest'
import { cognitiveSeeds } from '../../modules/cognitive/generated/seeds'
import { getMathSupportTool } from '../../modules/math-learning-support/catalog'
import { matchesMathSupportCognitiveConfig } from '../../modules/math-learning-support/reuse-cognitive'

it.each([
  'existing_symbolquantity', 'existing_numberline_100_a', 'existing_numberline_100_b',
  'existing_numberline_1000_a', 'existing_numberline_1000_b', 'existing_timedarithmetic_p1',
  'existing_timedarithmetic_p2', 'existing_timedarithmetic_p3', 'existing_fractionrelations', 'existing_wordproblem',
])('keeps the exact registered original math configuration for %s', id => {
  const tool = getMathSupportTool(id)
  const seed = cognitiveSeeds.find(row => row.testType === tool.testType && row.configVersion === tool.configVersion
    && row.engineVersion === tool.engineVersion && row.scoringVersion === tool.scoringVersion)!
  expect(seed).toBeDefined()
  expect(matchesMathSupportCognitiveConfig(tool, seed)).toBe(true)
  expect(matchesMathSupportCognitiveConfig(tool, { ...seed, configVersion: 'changed' })).toBe(false)
})

it('keeps the authored 120-second standard arithmetic window', () => {
  const tool = getMathSupportTool('existing_timedarithmetic_p1')
  const seed = cognitiveSeeds.find(row => row.testType === tool.testType && row.configVersion === tool.configVersion)!
  expect(seed.config.windowMs).toBe(120_000)
  expect(matchesMathSupportCognitiveConfig(tool, { ...seed, config: { ...seed.config, windowMs: 60_000 } })).toBe(false)
})
