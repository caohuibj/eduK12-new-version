import api from './client'
import type {CatalogClassificationTag} from './catalogDiscovery'
export type Axis='CONTENT'|'PARAMETERS'|'REPORT'
export type Selection={toolKey:string;CONTENT:string;PARAMETERS:string;REPORT:string}
export type VersionPart={axis:Axis;version:string;hash:string;sourceVersion:string;payload:unknown;reference:unknown}
export type StandardState={id:string;state:'APPROVED'|'TRIAL_RUNNING'|'TRIAL_FAILED'|'ONLINE'|'WITHDRAWN';version:number;approvedBy:string;approvedAt:string;latestTrial:string|null;blockers:string[];combinationHash:string;versions:Record<Axis,{version:string;hash:string}>;reference?:unknown;entries?:StandardCatalogProduct[]}
export type StandardItem={toolKey:string;instrumentVersion:string;title:string;versions:Array<Pick<VersionPart,'axis'|'version'|'hash'>>;combinationHash:string|null;blockers:string[];releases:StandardState[];tags:string[];classificationTags?:CatalogClassificationTag[]}
export type StandardCatalogProduct = 'TRAINING' | 'SURVEY' | 'SCHOOL' | 'TEACHER'
export type StandardCatalogIndexRelease = {
  id: string
  state: StandardState['state']
  combinationHash: string
  versions: Record<Axis, string>
  entries: StandardCatalogProduct[]
}
export type StandardCatalogScopeTarget = {
  toolKey: string
  instrumentVersion: string
  releases: readonly Pick<StandardCatalogIndexRelease, 'id' | 'combinationHash'>[]
}
export type StandardCatalogIndexRow = {
  toolKey: string
  instrumentVersion: string
  title: string
  releases: StandardCatalogIndexRelease[]
  sourceKind: 'CODE_PACKAGE' | 'DB_IMPORTED'
  nativeStatus: string | null
  nativeVisibility: string | null
  abbreviation: string | null
  family: string | null
  construct: string | null
  locale: string | null
  governanceAvailable: boolean
  identityConflict: boolean
  legacySearchTerms: string[]
  respondentTypes: string[]
  minAge: number | null
  maxAge: number | null
  minGrade: number | null
  maxGrade: number | null
  sourceOnly: boolean
}
export type StandardDetail={available:VersionPart[];selection:Selection;history:StandardState[];versionMappings?:Array<{identity:{releaseId:string};axes?:Partial<Record<Axis,{sourceVersion:string}>>;measurement:{pointer:{releaseId:string;contentHash:string}|null;status:string}}>;
 trials:Array<{releaseId:string;runId:string;caseIndex:number;recordHash:string;createdAt:string;scores?:unknown;report?:unknown}>;reference:unknown}
export type StandardPreview={combinationHash:string;blockers:string[];title:string;parts:Record<Axis,VersionPart>;template:unknown;reference:unknown}
export type StandardOnboardingEntry={
 scaleId:string|null;instrumentKey:string;instrumentVersion:string;name:string;
 measurementReleaseId:string|null;runtimePolicyHash:string|null;
 states:{imported:boolean;localizationReview:string;expertReview:string;scientificMaturity:string|null;scientificQualified:boolean;deployed:boolean;published:boolean;visible:boolean;trainingEntry:string;surveyEntry:string;trainingEntryPaused:boolean;surveyEntryPaused:boolean};
 stage:string;allowActivation:boolean;blockers:string[];
 nextActions:Array<{code:string;stage:string;owner:string;next:string}>
}
export type StandardOnboardingTarget=Pick<StandardOnboardingEntry,'instrumentKey'|'instrumentVersion'|'name'>
export async function standardRequest<T>(path:string,body?:unknown):Promise<T>{const r=body===undefined?await api.get<T>('/platform/survey-standard'+path):await api.post<T>('/platform/survey-standard'+path,body);if(r.code!==0||r.data==null)throw new Error(r.message||'操作未完成');return r.data}

export interface StandardOnboardingStatusPage {list:StandardOnboardingEntry[];pageSize:number;hasMore:boolean;nextCursor:string|null}
