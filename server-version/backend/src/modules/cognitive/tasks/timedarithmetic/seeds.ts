import type { CognitiveSeed } from '../../task-seed.types'
import { gradeNames, makeConfig, versionFor, type Band } from './protocol'
export const seeds:CognitiveSeed[]=(Object.keys(gradeNames) as Band[]).map(band=>({
  testType:'timedarithmetic', configVersion:versionFor(band),engineVersion:'1.0.0',scoringVersion:'1.0.0',status:'DRAFT',
  name:'限时算术答案生成 · '+gradeNames[band], config:makeConfig(band,'standard'),
}))
