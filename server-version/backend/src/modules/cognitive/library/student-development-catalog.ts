import type { CognitiveLibraryCatalogEntry } from './catalog-contract'
import { learningIdentities } from '../../student-development/learning/identity'
import type { LearningTask } from '../../student-development/learning/materials'
import { learningNotes } from '../../student-development/learning/task-definition'

export function buildLearningCatalog(task: LearningTask): CognitiveLibraryCatalogEntry {
  const { testType, name, construct } = learningIdentities[task]
  const { summary, boundary, primary } = learningNotes[task]
  return { testType, taxonomy: { label: name, primary: construct, secondary: [], aliases: [task],
    rationale: summary, metrics: primary, reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: summary, plainAbilityHint: summary, interactionFamily: 'button_choice', rtSensitivity: 'low',
    fineMotorSensitivity: 'low', adminScientificNotes: boundary, knownLimitations: [boundary],
    sourceNotes: ['eduK12 学生发展三场景开发规格包 v1.0.0 之 03、05、09、10'],
    rightsProvenance: '冻结试测规格提供原创中文材料。' }
}
