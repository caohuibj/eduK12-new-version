import type { CognitiveLibraryCatalogEntry } from './catalog-contract'
import { specialtyIdentities, type SpecialtyTask } from '../../student-development/specialty/identity'
import { specialtyNotes } from '../../student-development/specialty/task-definition'

export function buildSpecialtyCatalog(task: SpecialtyTask): CognitiveLibraryCatalogEntry {
  const { testType, name, primary } = specialtyIdentities[task]
  const note = specialtyNotes[task]
  return { testType, taxonomy: { label: name, primary, secondary: task === 'G05' ? ['11.06'] : task === 'G07' ? ['08.07']
    : task === 'G04' ? ['08.05'] : [], aliases: [task], rationale: note.summary, metrics: note.primary,
    reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: note.summary, plainAbilityHint: note.summary, interactionFamily: task === 'G05' || task === 'G07' ? 'typed_recall' : 'button_choice',
    rtSensitivity: 'low', fineMotorSensitivity: 'low', adminScientificNotes: note.boundary, knownLimitations: [note.boundary],
    sourceNotes: ['eduK12 学生发展三场景开发规格包 v1.0.0 之 02、05、09、10'], rightsProvenance: '原包冻结原创中文材料。' }
}
