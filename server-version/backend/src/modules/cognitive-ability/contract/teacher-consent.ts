/** The opt-in applies only to the exact Teacher SELF controlled product. */
export const cognitiveAbilityTeacherConsentPolicy = 'cognitive_ability_teacher_self_v1'
export const cognitiveAbilityTeacherConsentVersion = 'cognitive-ability-teacher-self-v1'

export function isCognitiveAbilityTeacherConsentResource(resource: { resourceKind: string; resourceKey: string; resourceVersion: string }) {
  return resource.resourceKind === 'BUNDLE' && resource.resourceVersion === '1.0.0'
    && /^education-composition:TEACHER:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:TEACHER:SELF:1\.0\.0$/.test(resource.resourceKey)
}

export function cognitiveAbilityTeacherConsentPurpose(resource: { resourceKind: string; resourceKey: string; resourceVersion: string }) {
  return `${cognitiveAbilityTeacherConsentPolicy}:${resource.resourceKind}:${resource.resourceKey}:${resource.resourceVersion}`
}
