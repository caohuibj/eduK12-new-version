import type { RequestHandler } from 'express'

export const publicSurveyCollectionEnabled = () => process.env.SURVEY_WORKSPACE_ENABLED==='true' && process.env.SURVEY_PUBLICATION_ENABLED==='true'

export const publicSurveyFeatureGuard: RequestHandler = (_req,res,next)=>{
  if(!publicSurveyCollectionEnabled())
    return res.status(404).json({code:-1,message:'Survey 研究采集尚未启用',data:null})
  next()
}
