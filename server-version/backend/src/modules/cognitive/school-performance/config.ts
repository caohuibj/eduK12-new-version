import { fieldKeys, isFieldKey, singleBlock, material } from '../field-observation/protocol'
import { z } from 'zod'
export const schoolMaterials = {
  picturenarration: 'picturenarration-mandarin-work-v1',
  picturewriting: 'picturewriting-mandarin-work-v1',
  alternativeuses: 'alternativeuses-mandarin-work-v1',
  creativerevision: 'creativerevision-mandarin-work-v1',
  rapidnaming: 'rapidnaming-familiar-icons-v1',
  ...(Object.fromEntries(fieldKeys.map((k) => [k, material(k)])) as Record<(typeof fieldKeys)[number], string>),
} as const
export type SchoolTask = keyof typeof schoolMaterials
export function isSchoolTask(type: string): type is SchoolTask {
  return Object.prototype.hasOwnProperty.call(schoolMaterials, type)
}
export function schoolConfig(key: SchoolTask) {
  return z
    .object({
      totalTrials:
        isFieldKey(key) && singleBlock(key)
          ? z.literal(1)
          : z.union([z.literal(1), z.literal(2), z.literal(3)]),
      stimulusSetVersion: z.literal(schoolMaterials[key]),
      report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
    })
    .strict()
}
export const examinerTaskKeys = ['hanziwordreading', ...Object.keys(schoolMaterials)]
export function isExaminerTask(type: string) {
  return type === 'hanziwordreading' || isSchoolTask(type)
}
