import {teachingEvaluationAdmission} from '../form/teaching-evaluation'
import {Prisma} from '@prisma/client'
import type {ToolLicenseProduct} from './contracts'
import {eligibleStandards} from '../measurement-content/eligible-standard'
import {educationCognitiveProfileHeaderJoins} from '../education-tools/public-source.headers'
import {surveyCognitiveProfileReadyHeader} from '../survey/cognitive-profile-readiness'
import {trainingGovernedDirectoryFilter} from '../questionnaire-product/training-governed-definition'

const prefixed=(family:Prisma.Sql,key:Prisma.Sql)=>Prisma.sql`CASE WHEN ${key} LIKE ${family}||':%' THEN ${key} ELSE ${family}||':'||${key} END`
const approved=(product:ToolLicenseProduct,resource:Prisma.Sql,hash:Prisma.Sql)=>Prisma.sql`EXISTS(
 SELECT 1 FROM survey_tool_policies policy WHERE policy.product=${product} AND policy.resource_key=${resource}
  AND policy.fingerprint=${hash} AND policy.decision='APPROVED' AND NOT policy.paused)`
const releaseNotStopped=(release:Prisma.Sql)=>Prisma.sql`NOT EXISTS(SELECT 1 FROM scale_library_emergency_stops stop
 WHERE stop.target_kind='RELEASE' AND stop.target_id=${release})`

/** Stable commercial identities, not exact release IDs. No private drafts or
 * source bodies leave this bounded projection. Consumers still validate their
 * exact versions, distributions and runtime prerequisites at publication/start.
 * Each entrance advertises only supported, approved execution sources. */
export function eligibleLicenseSourcesSql(product:ToolLicenseProduct){
 const education=product==='SCHOOL'||product==='TEACHER'
 const sources:Prisma.Sql[]=[Prisma.sql`
  SELECT 'SCALE:'||s.tool_key AS key,COALESCE(NULLIF(s.snapshot->>'title',''),s.tool_key) AS name,'SCALE'::text AS family,
   CASE WHEN native.standard_source_kind='CODE_PACKAGE' THEN jsonb_build_array('SCALE',s.tool_key,native.instrument_version) END AS binding,
   native.instrument_version AS version
  ${eligibleStandards(product)}`]

 // Exact approved profiles are the common public cognitive source. Survey's
 // metadata readiness mirrors its existing catalog, rather than counting an
 // approved but unadapted media/reference profile as a publishable candidate.
 sources.push(Prisma.sql`SELECT 'COGNITIVE:'||c.test_type AS key,c.name AS name,'COGNITIVE'::text AS family,
   jsonb_build_array('COGNITIVE',c.test_type,c.engine_version,c.scoring_version,c.config_version,e.metadata#>>'{configuration,profile}') AS binding,
   concat(c.config_version,' · ',e.metadata#>>'{configuration,profile}',' · 引擎 ',c.engine_version,' / 计分 ',c.scoring_version) AS version
  FROM (SELECT 1) anchor ${educationCognitiveProfileHeaderJoins(product)}
  WHERE ${releaseNotStopped(Prisma.sql`m.id`)}
   ${product==='SURVEY'?Prisma.sql`AND ${surveyCognitiveProfileReadyHeader}`:Prisma.empty}`)

 if(product==='SURVEY')sources.push(Prisma.sql`
  SELECT ${prefixed(Prisma.sql`t.family`,Prisma.sql`t.tool_key`)} AS key,t.title AS name,t.family,
   CASE WHEN t.family='COGNITIVE' AND m.family='COGNITIVE' THEN
      jsonb_build_array('COGNITIVE',m.content#>>'{executable,testType}',m.content#>>'{executable,engineVersion}',m.content#>>'{executable,scoringVersion}',
        m.content->>'instrumentVersion',t.snapshot#>>'{unit,compiledDefinition,artifact,identity,profile}')
    WHEN t.family='BUNDLE' AND t.snapshot#>>'{nativeBundle,source,definitionHash}'=t.snapshot#>>'{nativeBundle,definition,contentHash}' THEN
      jsonb_build_array('BUNDLE',t.snapshot#>>'{nativeBundle,definition,bundleSnapshot,bundleKey}',t.snapshot#>>'{nativeBundle,definition,bundleSnapshot,bundleVersion}')
    WHEN t.family='SCALE' AND t.snapshot#>>'{unit,ref,kind}'='SCALE' AND t.snapshot#>>'{unit,provenance,instrumentClass}'='STANDARD'
     AND EXISTS (SELECT 1 FROM survey_standard_releases frozen
      WHERE 'survey-standard:'||frozen.id=t.snapshot#>>'{unit,ref,sourceId}'
       AND frozen.combination_hash=t.snapshot#>>'{unit,ref,sourceVersion}'
       AND frozen.tool_key=t.snapshot#>>'{unit,provenance,code}'
       AND frozen.snapshot->>'instrumentVersion'=t.snapshot#>>'{unit,provenance,standardInstrumentVersion}'
       AND frozen.snapshot#>'{parts,CONTENT,reference,metadata,databaseSource}' IS NULL) THEN
      jsonb_build_array('SCALE',t.snapshot#>>'{unit,provenance,code}',t.snapshot#>>'{unit,provenance,standardInstrumentVersion}')
    WHEN t.family='SCALE' AND t.snapshot#>>'{unit,ref,kind}'='SCALE' AND t.snapshot#>>'{unit,provenance,instrumentClass}'='STANDARD'
     AND EXISTS (SELECT 1 FROM scales verified WHERE verified.id=t.snapshot#>>'{unit,ref,sourceId}'
      AND verified.standard_source_kind='CODE_PACKAGE' AND verified.instrument_class='STANDARD'
      AND verified.code=t.snapshot#>>'{unit,provenance,code}' AND verified.instrument_version=t.snapshot#>>'{unit,ref,sourceVersion}') THEN
      jsonb_build_array('SCALE',t.snapshot#>>'{unit,provenance,code}',t.snapshot#>>'{unit,ref,sourceVersion}')
   END AS binding,t.tool_version AS version
  FROM survey_governed_tools t LEFT JOIN measurement_content_releases m ON m.id=t.measurement_release->>'releaseId'
   AND m.content_hash=t.measurement_release->>'contentHash' AND m.layer='MEASUREMENT' AND m.status='PUBLISHED'
  WHERE t.state='ONLINE' AND t.family IN ('SCALE','FORM','COGNITIVE','SJT','COMBINATION','BUNDLE')
   AND ${approved(product,Prisma.sql`'governed-release:'||t.id`,Prisma.sql`t.snapshot_hash`)}
   AND (t.family IN ('FORM','COMBINATION','BUNDLE') OR (m.id IS NOT NULL AND ${releaseNotStopped(Prisma.sql`m.id`)}))`)

 if(product==='TRAINING')sources.push(Prisma.sql`
  SELECT ${prefixed(Prisma.sql`t.family`,Prisma.sql`t.tool_key`)} AS key,t.title AS name,t.family,NULL::jsonb AS binding,t.tool_version AS version
  FROM survey_governed_tools t WHERE ${trainingGovernedDirectoryFilter()}`)

 if(education)sources.push(Prisma.sql`
  SELECT ${prefixed(Prisma.sql`'FORM'`,Prisma.sql`t.tool_key`)} AS key,t.title AS name,'FORM'::text AS family,NULL::jsonb AS binding,t.tool_version AS version
  FROM survey_governed_tools t WHERE t.family='FORM' AND t.state='ONLINE'
   AND ${teachingEvaluationAdmission(product as 'SCHOOL'|'TEACHER')} AND (EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(t.snapshot#>'{reference,metadata,annotations,educationApplicability,administrations}')='array'
    THEN t.snapshot#>'{reference,metadata,annotations,educationApplicability,administrations}' ELSE '[]'::jsonb END) administration
    WHERE administration->>'population'=${product==='SCHOOL'?'STUDENT':'TEACHER'}
     AND administration->>'responseMode' IN (${Prisma.join(product==='SCHOOL'?['SELF','PARENT_REPORT','TEACHER_REPORT']:['SELF','STUDENT_REPORT'])}))
    OR (${product}='TEACHER' AND t.reference#>>'{metadata,annotations,teachingEvaluationRole}' IN ('PEER','EXPERT')
      AND t.snapshot#>'{reference,metadata,annotations,educationExpertApplicability,administrations}' @> '[{"population":"TEACHER","responseMode":"EXPERT_REPORT","targetKind":"PERSON"}]'::jsonb))`)

 // Public native SJT sources retain their real publication/measurement policy;
 // private authors' versions are deliberately absent from a system-wide picker.
 if(product!=='SURVEY')sources.push(Prisma.sql`
  SELECT 'SJT:'||source.instrument_key AS key,source.title AS name,'SJT'::text AS family,NULL::jsonb AS binding,NULL::text AS version FROM (
   SELECT r.instrument_key,COALESCE(r.package#>>'{definition,source,title}',r.instrument_key) AS title,r.measurement_release_id,
    r.package#>>'{definition,respondentType}' AS respondent FROM sjt_author_releases r
    WHERE r.status='PUBLISHED' AND (r.authorization_policy IS NULL OR r.authorization_policy='COURSE_GRANT_V1')
   UNION ALL SELECT mapping.instrument_key,mapping.instrument_key,mapping.measurement_release_id,NULL::text
    FROM static_sjt_measurement_mappings mapping WHERE mapping.measurement_release_id IS NOT NULL AND mapping.deployment_hash IS NOT NULL
  ) source JOIN measurement_content_releases m ON m.id=source.measurement_release_id
  WHERE m.family='SJT' AND m.layer='MEASUREMENT' AND m.status='PUBLISHED' AND m.scope->>'kind'='PLATFORM'
   AND ${releaseNotStopped(Prisma.sql`m.id`)}
   ${education?Prisma.sql`AND COALESCE(source.respondent,m.content#>>'{executable,respondentType}') IN ('participant_self_report',${product==='SCHOOL'?'student_self_report':'teacher_self_report'})`:Prisma.empty}`)

 // Library approval is a different identity from standard C/P/R. Its immutable
 // scoped content_key is stable across versions; it never aliases a release UUID.
 sources.push(Prisma.sql`
  SELECT ${prefixed(Prisma.sql`'SCALE'`,Prisma.sql`m.content_key`)} AS key,COALESCE(submission.metadata->>'title',submission.snapshot->>'title',m.content_key) AS name,'SCALE'::text AS family,NULL::jsonb AS binding,m.content->>'instrumentVersion' AS version
  FROM scale_library_entries entry JOIN scale_library_submissions submission ON submission.id=entry.submission_id
   JOIN measurement_content_releases m ON m.id=entry.release_id
  WHERE entry.status='ACTIVE' AND submission.status='APPROVED' AND m.family='SCALE' AND m.layer='MEASUREMENT' AND m.status='PUBLISHED'
   AND ${releaseNotStopped(Prisma.sql`m.id`)}
   ${education?Prisma.sql`AND submission.dependency_release_ids=ARRAY[]::text[]
    AND submission.snapshot#>>'{compiledDefinition,referencePolicy,type}'='none'
    AND submission.snapshot->>'educationApplicabilityCompilerVersion'='EDUCATION_APPLICABILITY_V1'
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(submission.snapshot#>'{educationApplicability,administrations}')='array'
     THEN submission.snapshot#>'{educationApplicability,administrations}' ELSE '[]'::jsonb END) administration
     WHERE administration->>'population'=${product==='SCHOOL'?'STUDENT':'TEACHER'}
      AND administration->>'responseMode' IN (${Prisma.join(product==='SCHOOL'?['SELF','PARENT_REPORT','TEACHER_REPORT']:['SELF'])}))`
    :Prisma.sql`AND ${approved(product,Prisma.sql`'release:'||m.id`,Prisma.sql`m.content_hash`)}`}`)

 // Native published bundles have a genuine Training/education execution adapter;
 // governed education COMBINATION/BUNDLE headers only permit preview.
 if(product!=='SURVEY'&&(education||process.env.BUNDLE_PRODUCTS_ENABLED==='true'))sources.push(Prisma.sql`
  SELECT ${prefixed(Prisma.sql`'BUNDLE'`,Prisma.sql`bundle."bundleKey"`)} AS key,bundle.content#>>'{manifest,definition,name}' AS name,'BUNDLE'::text AS family,
   jsonb_build_array('BUNDLE',bundle."bundleKey",bundle."bundleVersion") AS binding,bundle."bundleVersion" AS version
  FROM bundle_package_releases bundle WHERE bundle.status='PUBLISHED'
   AND bundle.content#>'{manifest,definition,respondentTypes}'='["SELF"]'::jsonb
   AND (bundle.content#>'{manifest,definition,initiationModes}' ? 'TEACHER_ASSIGNMENT'
    ${product==='TEACHER'?Prisma.empty:Prisma.sql`OR bundle.content#>'{manifest,definition,initiationModes}' ? ${product==='SCHOOL'?'STUDENT_COURSE':'ANONYMOUS_SELF'}`})
   ${product==='TEACHER'?Prisma.sql`AND COALESCE(bundle.content#>>'{manifest,definition,population,subjectPopulation}','')<>'youth'`:Prisma.empty}`)
 return Prisma.join(sources,' UNION ALL ')
}

export function licenseToolDirectorySql(product:ToolLicenseProduct){
 return Prisma.sql`SELECT key,min(name COLLATE "C") AS name,family FROM (${eligibleLicenseSourcesSql(product)}) candidates
  WHERE key IS NOT NULL AND NULLIF(btrim(name),'') IS NOT NULL GROUP BY key,family`
}
