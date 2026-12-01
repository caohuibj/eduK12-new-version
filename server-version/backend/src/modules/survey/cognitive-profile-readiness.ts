import { isExaminerTask } from '../cognitive/school-performance/config'
import {Prisma} from '@prisma/client'
import type {CognitiveProfileArtifact} from '../assessment-authorization/cognitive-profile-artifact'
import {cognitiveCatalog} from '../cognitive/generated/catalog'


const nativeTestTypes = Object.keys(cognitiveCatalog).filter(key=>key!=='motorretention'&&!isExaminerTask(key)&&!/^(?:ecab|enmr|stu)_/.test(key))
const selectableTestTypes = [...nativeTestTypes,'enmr_choice']

export function isSurveyControlledMatrixResearchArtifact(artifact:CognitiveProfileArtifact|undefined):boolean{
  return artifact?.schemaVersion===2 && artifact.identity.testType==='enmr_choice' && artifact.identity.profile==='research'
    && artifact.identity.engineVersion==='1.0.0' && artifact.identity.scoringVersion==='1.0.0' && Boolean(artifact.execution)
    && artifact.execution!.referenceDefinitions.length===0 && artifact.execution!.compiledRuntime.referenceBindingDefinition.selections.length===0
}
const requirements={hasPresentation:false,referenceCount:0}

/** Grant compilation and first OPEN use the same execution facts from the exact artifact. */
export function isSurveyCognitiveProfileReady(artifact:CognitiveProfileArtifact|undefined):boolean{
  const execution=artifact?.execution
  return isSurveyControlledMatrixResearchArtifact(artifact) || (artifact?.schemaVersion===2&&nativeTestTypes.includes(artifact.identity?.testType)
    &&execution?.presentation===null
    &&execution.referenceDefinitions?.length===requirements.referenceCount
    &&execution.compiledRuntime?.referenceBindingDefinition?.selections?.length===requirements.referenceCount)
}

/** The existing catalog and license joins expose the same immutable metadata
 * without loading the artifact. Entry and recipient authority stay with their callers. */
export const surveyCognitiveProfileReadyHeader=Prisma.sql`
  c.status='PUBLISHED' AND m.status='PUBLISHED' AND m.family='COGNITIVE' AND m.layer='MEASUREMENT'
  AND m.scope->>'kind'='PLATFORM' AND t.template_hash IS NOT NULL
  AND c.test_type IN (${Prisma.join(selectableTestTypes)}) AND m.content#>'{executable,presentation}'='null'::jsonb
  AND e.metadata->'executionRequirements' @> ${JSON.stringify(requirements)}::jsonb`
