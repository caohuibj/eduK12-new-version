import {Prisma,type PrismaClient} from '@prisma/client'
import {z} from 'zod'
import {AdminPermissionError} from '../admin-permissions/service'
import {toolLicenseKeySchema,toolLicenseProductSchema,type ToolLicenseProduct,type ToolLicenseFamily} from './contracts'

import {licenseToolDirectorySql} from './directory-sources'
export {licenseToolDirectorySql} from './directory-sources'

type Db=PrismaClient|Prisma.TransactionClient
export type LicenseSubject={id:string;label:string;description?:string}
export type LicenseToolFamily=ToolLicenseFamily
export type LicenseTool={key:string;name:string;family:LicenseToolFamily}
const productSchema=toolLicenseProductSchema
const pageSchema=z.object({q:z.string().trim().max(160).default(''),page:z.number().int().min(1).max(10000).default(1)}).strict()
const subjectId=z.string().guid()
const PAGE_SIZE=25
function parse<T>(schema:z.ZodType<T>,raw:unknown):T{
 const result=schema.safeParse(raw)
 if(!result.success)throw new AdminPermissionError(400,'工具授权目录参数无效')
 return result.data
}

/** Metadata only. The caller must enforce system administration; a directory
 * row never supplies entry administration, exact use or private-data access. */
function subjects(product:ToolLicenseProduct,ids?:readonly string[],lock=false){
 const scoped=ids?Prisma.sql`AND o.id=ANY(${ids}::text[]) ORDER BY o.id`:Prisma.empty
 if(product==='SCHOOL'||product==='TEACHER')return Prisma.sql`
  SELECT o.id,o.name AS label,${product==='SCHOOL'?'School 已开通学校':'Teacher 已开通学校'}::text AS description
  FROM organizations o JOIN education_product_entitlements e ON e.organization_id=o.id
    AND e.product=${product==='SCHOOL'?'HUISCHOOL':'HUITEACHER'} AND e.status='ACTIVE'
  WHERE o.product_domain='SCHOOL' AND o.status='ACTIVE'
  ${scoped} ${lock?Prisma.sql`FOR SHARE OF o,e`:Prisma.empty}`
 const qualification=product==='TRAINING'
  ?Prisma.sql`u.account_domain IN ('TRAINING','LEGACY') AND u.role='TEACHER' AND u.teacher_approved`
  :Prisma.sql`u.account_domain='SURVEY' AND g.status='ACTIVE' AND m.enabled`
 const accounts=Prisma.sql`
  SELECT u.id,CASE WHEN NULLIF(btrim(u.nickname),'') IS NULL THEN u.username
   ELSE u.nickname||'（'||u.username||'）' END AS label,u.username AS description,u.expires_at
  FROM users u ${product==='SURVEY'?Prisma.sql`JOIN survey_researcher_grants g ON g.user_id=u.id JOIN survey_mfa_credentials m ON m.user_id=u.id`:Prisma.empty}
  WHERE ${qualification} AND u.platform_role='STANDARD' AND u.is_active AND NOT u.is_frozen AND NOT u.must_change_password
  ${ids?Prisma.sql`AND u.id=ANY(${ids}::text[]) ORDER BY u.id`:Prisma.empty}
  ${!lock?Prisma.empty:product==='SURVEY'?Prisma.sql`FOR SHARE OF u,g,m`:Prisma.sql`FOR SHARE OF u`}`
 // Read the clock after the row locks are acquired.
 return Prisma.sql`WITH accounts AS ${lock?Prisma.sql`MATERIALIZED`:Prisma.empty} (${accounts})
  SELECT id,label,description FROM accounts WHERE expires_at IS NULL OR expires_at>clock_timestamp()`
}

export async function eligibleBatchSubjects(db:Db,product:ToolLicenseProduct,ids:readonly string[],lock:boolean){
 const rows=await db.$queryRaw<LicenseSubject[]>(subjects(product,ids,lock))
 return new Map(rows.map(row=>[row.id,row]))
}

export async function listLicenseSubjects(db:Db,rawProduct:ToolLicenseProduct,raw:{q?:string;page?:number}={}){
 const product=parse(productSchema,rawProduct),input=parse(pageSchema,raw)
 const rows=await db.$queryRaw<LicenseSubject[]>(Prisma.sql`WITH eligible AS (${subjects(product)})
  SELECT id,label,description FROM eligible WHERE ${input.q}='' OR strpos(lower(label),lower(${input.q}))>0 OR strpos(lower(id),lower(${input.q}))>0
  ORDER BY label COLLATE "C",id LIMIT ${PAGE_SIZE+1} OFFSET ${(input.page-1)*PAGE_SIZE}`)
 return {list:rows.slice(0,PAGE_SIZE),hasMore:rows.length>PAGE_SIZE}
}
export async function requireLicenseSubject(db:Db,rawProduct:ToolLicenseProduct,rawId:string){
 const product=parse(productSchema,rawProduct),id=parse(subjectId,rawId)
 const [row]=await db.$queryRaw<LicenseSubject[]>(subjects(product,[id],true))
 if(!row)throw new AdminPermissionError(403,'授权对象当前资格或对应产品开通状态不可用')
 return row
}

async function toolRows(db:Db,product:ToolLicenseProduct,condition:Prisma.Sql,limit:number,offset=0){
 return db.$queryRaw<LicenseTool[]>(Prisma.sql`SELECT key,name,family FROM (${licenseToolDirectorySql(product)}) eligible
  WHERE ${condition} ORDER BY key COLLATE "C" LIMIT ${limit} OFFSET ${offset}`)
}
export {listLicenseTools, listCurrentLicenseSet, listLicenseTaxonomy, getLicenseToolDetails} from './taxonomy-directory'
export async function requireLicenseTools(db:Db,rawProduct:ToolLicenseProduct,rawKeys:readonly string[]){
 const product=parse(productSchema,rawProduct),keys=parse(z.array(toolLicenseKeySchema).min(1).max(128).refine(value=>new Set(value).size===value.length),rawKeys)
 const rows=await toolRows(db,product,Prisma.sql`key=ANY(${keys}::text[])`,keys.length)
 const found=new Map(rows.map(row=>[row.key,row]))
 if(found.size!==keys.length)throw new AdminPermissionError(403,'所选工具当前未准入、已撤下或该入口没有可用执行来源')
 return keys.map(key=>found.get(key)!)
}
