import { expect, it } from 'vitest'
import { getMathSupportTool } from '../../modules/math-learning-support/catalog'
import { matchesMathSupportStandardVersion } from '../../modules/math-learning-support/reuse-measurements'
import { registeredParts } from '../../modules/survey/standard-triplet.model'

it.each(['academic_self_efficacy_mathematics_zh_cn', 'value_cost_mathematics_zh_cn'])(
  'pins the exact original C/S/R hashes for %s', toolKey => {
    const tool = getMathSupportTool(toolKey + '@1.0.0')
    const parts = registeredParts(toolKey).filter(part => part.sourceVersion === '1.0.0')
    const content = parts.find(part => part.axis === 'CONTENT' && part.version === '1.0.0:1.0.0')
    const report = parts.find(part => part.axis === 'REPORT' && part.version === '1.1.0')
    expect(content).toBeDefined()
    expect(report).toBeDefined()
    const source = { toolKey, contentVersion: '1.0.0', reportVersion: '1.1.0', contentHash: content!.hash, reportHash: report!.hash }
    expect(matchesMathSupportStandardVersion(tool, source)).toBe(true)
    expect(matchesMathSupportStandardVersion(tool, { ...source, contentVersion: '1.1.0' })).toBe(false)
    expect(matchesMathSupportStandardVersion(tool, { ...source, reportHash: '0'.repeat(64) })).toBe(false)
  },
)
