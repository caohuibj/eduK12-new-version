import type { CognitiveLibraryCatalogEntry } from './catalog-contract'
import { emotionTestType } from '../../student-development/emotion/identity'
import { emotionLibraryDescription } from '../../student-development/emotion/task-definition'

export function buildEmotionCatalog(): CognitiveLibraryCatalogEntry {
  const { name, construct, summary, boundary, primary } = emotionLibraryDescription
  return { testType: emotionTestType, taxonomy: { label: name, primary: construct, secondary: [], aliases: ['H01'],
    rationale: summary, metrics: primary, reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: summary, plainAbilityHint: summary, interactionFamily: 'button_choice',
    rtSensitivity: 'low', fineMotorSensitivity: 'low', adminScientificNotes: boundary, knownLimitations: [boundary],
    sourceNotes: ['eduK12 学生发展三场景开发规格包 v1.0.0 之 04、05、09、10'], rightsProvenance: '原包冻结原创中文材料。' }
}
