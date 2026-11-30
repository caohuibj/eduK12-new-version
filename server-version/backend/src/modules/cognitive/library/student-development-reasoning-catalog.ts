import type { CognitiveLibraryCatalogEntry } from './catalog-contract'
import { reasoningIdentities } from '../../student-development/reasoning/identity'
import type { ReasoningTask } from '../../student-development/reasoning/materials'
import { reasoningNotes } from '../../student-development/reasoning/task-definition'

export function buildReasoningCatalog(task: ReasoningTask): CognitiveLibraryCatalogEntry {
  const { testType, name, construct } = reasoningIdentities[task]
  const { summary, limitation } = reasoningNotes[task]
  return { testType, taxonomy: { label: name, primary: construct, secondary: [], aliases: [task],
    rationale: summary, metrics: ['totalAccuracy', 'totalValid'], reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: summary, plainAbilityHint: summary, interactionFamily: 'button_choice', rtSensitivity: 'low',
    fineMotorSensitivity: 'low', adminScientificNotes: limitation, knownLimitations: [limitation],
    sourceNotes: ['eduK12 学生发展三场景开发规格包 v1.0.0 之 02、05、09、10'],
    rightsProvenance: '冻结试测规格提供原创中文材料。' }
}
