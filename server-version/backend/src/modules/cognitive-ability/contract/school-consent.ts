export const cognitiveAbilitySchoolConsentVersion = 'cognitive-ability-school-participation-v1'
export const cognitiveAbilitySchoolConsentScope = 'PRIVATE_RESPONDENT'
export const cognitiveAbilitySchoolConsentAcceptedAction = 'COGNITIVE_ABILITY_SCHOOL_PARTICIPATION_ACCEPTED'

export const cognitiveAbilitySchoolConsentPurpose = (assignmentId: string) =>
  'cognitive_ability_school_participation_v1:' + assignmentId
