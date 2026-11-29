import { z } from 'zod'
export const schoolMaterials = {
  picturenarration: 'picturenarration-mandarin-work-v1',
  picturewriting: 'picturewriting-mandarin-work-v1',
  alternativeuses: 'alternativeuses-mandarin-work-v1',
  creativerevision: 'creativerevision-mandarin-work-v1',
  rapidnaming: 'rapidnaming-familiar-icons-v1',
} as const
export type SchoolTask = keyof typeof schoolMaterials
export function isSchoolTask(type: string): type is SchoolTask {
  return Object.prototype.hasOwnProperty.call(schoolMaterials, type)
}
export function schoolConfig(key: SchoolTask) {
  return z
    .object({
      totalTrials: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      stimulusSetVersion: z.literal(schoolMaterials[key]),
      report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
    })
    .strict()
}
export const examinerTaskKeys = ['hanziwordreading', ...Object.keys(schoolMaterials)]
export function isExaminerTask(type: string) {
  return type === 'hanziwordreading' || isSchoolTask(type)
}
