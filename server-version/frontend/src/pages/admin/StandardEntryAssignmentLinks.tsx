import { standardAssignmentSearch, type StandardAssignmentTarget } from '../../admin/standardAssignmentTarget'
import type { StandardCatalogProduct } from '../../api/surveyStandard'
import { productOrigins, SURVEY_ADMIN_PATH } from '../../products/origins'

export default function StandardEntryAssignmentLinks({ entries, ...target }: StandardAssignmentTarget & { entries?: readonly StandardCatalogProduct[] }) {
  const origins = productOrigins()
  if (!origins || !entries?.some(product => product === 'TRAINING' || product === 'SURVEY')) return null
  const search = standardAssignmentSearch(target)
  return <div className="system-actions" aria-label="入口固定版本分配">
    {entries.includes('TRAINING') && <a href={origins.admin+'/admin/training/resources'+search} target="_blank" rel="noreferrer">Training 固定版本分配</a>}
    {entries.includes('SURVEY') && <a href={origins.admin+SURVEY_ADMIN_PATH+search} target="_blank" rel="noreferrer">Survey 固定版本分配</a>}
  </div>
}
