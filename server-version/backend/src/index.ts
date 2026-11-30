import { mathSupportSchoolSettingsRouter } from './modules/math-learning-support/school-settings.routes'
import { mathSupportSchoolRouter } from './modules/math-learning-support/school.routes'
import trainingAdminRouter from './routes/trainingAdmin'
import {surveyGovernedToolsRouter,surveyGovernedUseRouter,surveyGovernedResearcherRouter} from './modules/survey/governed-tool.routes'
import huiteacherPrivateFormRuntimeRoutes from './modules/huiteacher/privateFormRuntime.routes'
import { educationSchoolAssessmentReportRouter, educationTeacherAssessmentReportRouter } from './modules/reporting/education-assessment-report.routes'
import { educationSchoolScaleReportRouter, educationTeacherScaleReportRouter } from './modules/reporting/education-scale-report.routes'
import {trainingScaleLibraryGovernanceRouter,surveyScaleLibraryGovernanceRouter} from './modules/scale-library-governance/routes'
import { cleanupExpiredTrainingCheckpoints } from './modules/composite/training-checkpoint.service'
import { startCheckinScheduleScheduler } from './services/checkinScheduleService'
import { startToolLicenseSettlement } from './modules/tool-licensing/settlement'
import { organizationInvitationsRouter } from './modules/organization/invitations'
import { adminPermissionsRouter, adminSecurityRouter, adminToolCatalogRouter } from './modules/admin-permissions/routes'
import {formalReferenceRouter,surveyFormalReferenceRouter} from './modules/measurement-content/formal-reference.routes'
import { parentAccountsRouter, platformUsersRouter } from './modules/parent-portal/accounts.routes'
import { parentToolPolicyRouter } from './modules/parent-portal/tool-policy.routes'
import { classroomRuntimeRouter } from './modules/mobile/classroom.routes'
import { assessmentRuntimeRouter } from './modules/mobile/assessment.routes'
import { mobileRouter } from './modules/mobile/routes'
import { parentLinksRouter, parentsRouter, parentPublicationRouter } from './modules/parent-portal/routes'
import { anonymousStudyRouter, publicAnonymousStudyRouter } from './modules/anonymous-study/routes'
import { surveyOriginGuard, platformSurveyOriginGuard } from './modules/survey/originGuard'
import { validateSurveyStartupConfig } from './modules/survey/startup.config'
import { surveyAuthRouter } from './modules/survey/auth.routes'
import { surveyProjectsRouter } from './modules/survey/projects.routes'
import { surveyReportDraftsRouter } from './modules/survey/report-drafts.routes'
import { surveyToolLibraryRouter } from './modules/survey/tool-library.routes'
import { surveyToolMediaRouter } from './modules/survey/media.routes'
import { surveyMaterialLibraryRouter } from './modules/survey/material-library.routes'
import { surveyBuilderRouter } from './modules/survey/builder.routes'
import { surveyMediaRouter } from './modules/survey/media.routes'
import { surveyWavesRouter } from './modules/survey/waves.routes'
import { surveyAnalyticsRouter } from './modules/survey/analytics.routes'
import { surveyExportsRouter } from './modules/survey/analytics.export.routes'
import { publicSurveyRouter } from './modules/survey/public.routes'
import {surveySystemDataRouter} from './modules/survey/system-data.routes'
import {surveyStandardTripletRouter} from './modules/survey/standard-triplet.routes'
import {surveyLibraryAdminRouter} from './modules/survey/library-admin.routes'
import { surveyPlatformRouter } from './modules/survey/platform.routes'
import assessmentInboxRoutes from './modules/assessment-policy/inbox.routes'
import { recordCspReport, cspMetricLines } from './services/cspReports'
import { createRedisRateLimiter } from './middleware/redisRateLimit'
import { cleanupStaleUploadDirectories } from './utils/uploadTemp'
import { cleanupStalePublicUploadAssets } from './services/checkinUploadCleanup'
import { resolveCheckinUploadCleanupConfig } from './config/checkinUploadCleanup'
import { startCheckinUploadCleanupScheduler } from './services/checkinUploadCleanupScheduler'
import bundleProductRoutes from './modules/bundle-product/routes'
import childCrossMethodRoutes from './modules/bundle-product/child-cross-method.routes'
import express from 'express'
import { publicAssessmentRateLimiters } from './middleware/publicAssessmentRateLimit'
import cors from 'cors'
import helmet from 'helmet'
import { createServer } from 'http'
import { config } from './config'
import { startBackgroundWorkers } from './config/backgroundWorkers'
import { prisma } from './config/database'
import { errorHandler, notFoundHandler } from './middleware/errorHandler'
import { authenticate, requireAdmin } from './middleware/auth'
import { logger } from './utils/logger'
import { socketService } from './services/socketService'
import { classroomSocketHandler } from './services/classroomSocketHandler'
import { requestId } from './middleware/requestId'
import { csrfProtection } from './middleware/csrf'
import { legacyUploadGuard } from './middleware/legacyUploadGuard'

// Redis缓存服务
import { cacheService } from './services/cacheService'
import { closeQueues, exportQueue, imageQueue, videoQueue } from './config/queue'
import { prismaPoolMetricLines, createQueueMetricSampler } from './services/resourceMetrics'
import { cleanupExpiredExportArtifacts } from './services/exportStorage'
import { cleanupExpiredSurveyExportTickets } from './modules/survey/analytics.export.service'
import { cleanupExpiredSurveyCheckpoints } from './modules/survey/checkpoint.service'
import { cleanupExpiredSubmissionIdempotencyReceipts } from './utils/submissionIdempotency'
import { recordRequestPhase, requestObservabilityMiddleware, recordNodeRequestCallback, runtimeMetricLines } from './services/runtimeObservability'
import { postgresActivityMetricLines } from './services/postgresActivityMetrics'
import { effectiveRuntimeResourceConfig } from './config/runtimeResources'
import { warmPasswordVerificationPool } from './services/passwordVerificationPool'
import { configuredInteger } from './services/boundedAdmissionGate'

// 导入路由
import legacyArchiveRoutes from './modules/legacy-archive/routes'
import authRoutes from './routes/auth'
import trainingWorkspaceRoutes from './routes/trainingWorkspace'
import campusAuthRoutes from './modules/campus/auth.routes'
import huiteacherAuthRoutes from './modules/huiteacher/auth.routes'
import huiteacherAdmissionRoutes from './modules/huiteacher/admission.routes'
import huiteacherStaffInviteRoutes from './modules/huiteacher/staffInvitation.routes'
import huiteacherOrganizationRoutes from './modules/huiteacher/organization.routes'
import huiteacherEvaluationRoutes from './modules/huiteacher/evaluation.routes'
import huiteacherFormsRoutes from './modules/huiteacher/forms.routes'
import huiteacherRunRoutes from './modules/huiteacher/run.routes'
import huiteacherFormRuntimeRoutes from './modules/huiteacher/formRuntime.routes'
import huiteacherGroupReportRoutes from './modules/huiteacher/groupReport.routes'
import huiteacherGroupLongitudinalRoutes from './modules/huiteacher/groupLongitudinalReport.routes'
import huiteacherScaleRuntimeRoutes from './modules/huiteacher/scaleRuntime.routes'
import {createTeacherAssessmentRuntimeRouter} from './modules/huiteacher/assessmentRuntime.routes'
import {teacherAssessmentRuntimeSource} from './modules/huiteacher/assessmentRuntime.source'
import fieldCompositionRoutes from './modules/huiteacher/fieldComposition.routes'
import huiteacherPersonalScaleRoutes from './modules/huiteacher/personalScale.routes'
import huiteacherObserverRoutes from './modules/huiteacher/observer.routes'
import huiteacherConsensusRoutes from './modules/huiteacher/consensus.routes'
import huiteacherFieldFormRoutes from './modules/huiteacher/fieldForm.routes'
import huiteacherExpertRegistrationRoutes from './modules/huiteacher/expertRegistration.routes'
import huiteacherFieldFeedbackRoutes from './modules/huiteacher/fieldFeedback.routes'
import huiteacherStudentEvaluationRoutes from './modules/huiteacher/studentEvaluation.routes'
import huiteacherImprovementRoutes from './modules/huiteacher/improvement.routes'
import {campusReportPrivacyRoutes,teacherReportPrivacyRoutes} from './modules/report-privacy/routes'
import platformEducationRoutes from './modules/huiteacher/platform.routes'
import { huiteacherOriginGuard } from './modules/huiteacher/originGuard'
import campusAdmissionRoutes from './modules/campus/admission.routes'
import campusStaffRoutes from './modules/campus/staff.routes'
import campusPersonnelRoutes from './modules/campus/personnel.routes'
import { schoolOriginGuard } from './modules/campus/originGuard'
import campusOrganizationRoutes from './modules/campus/organization.routes'
import campusRecoveryRoutes from './modules/campus/recovery.routes'
import campusActivityRoutes from './modules/campus/activity.routes'
import campusActivityRunRoutes from './modules/campus/activity.run.routes'
import campusParentRoutes from './modules/campus/parent.routes'
import campusReportRoutes from './modules/campus/report.routes'
import campusPeerRoutes from './modules/campus/peer.routes'
import campusCompositeRoutes from './modules/campus/composite.routes'
import userRoutes from './routes/users'
import courseRoutes from './routes/courses'
import assignmentRoutes from './routes/assignments'
import checkinRoutes from './routes/checkins'
import videoRoutes from './routes/videos'
import teacherCodeRoutes from './routes/teacherCodes'
import uploadRoutes from './routes/uploads'
import scaleRoutes from './routes/scales'
import scaleLibraryRoutes from './routes/scaleLibrary'
import situationalRoutes from './routes/situational'
import sjtAuthoringRoutes from './routes/sjtAuthoring'
import sjtTeacherParticipationRoutes from './routes/sjtTeacherParticipation'
import { createMathSupportSelfRouter } from './modules/math-learning-support/self.routes'
import questionnaireRoutes from './routes/questionnaires'
import questionnaireProductRoutes from './modules/questionnaire-product/routes'
import documentRoutes from './routes/documents'
import publicRoutes from './routes/public'
import generalQuestionnaireRoutes from './routes/generalQuestionnaires'
import classroomRoutes from './routes/classrooms'
// 认知测评路由（D3+；仅在 COGNITIVE_MODULE_ENABLED=true 时挂载）
import cognitiveRoutes from './modules/cognitive/cognitive.routes'
import cognitivePublicRoutes from './modules/cognitive/cognitive.public.routes'
import compositeRoutes from './modules/composite/composite.routes'
import compositePublicRoutes from './modules/composite/composite.public.routes'
import capabilitiesRoutes from './routes/capabilities'
import materialGrantRoutes from './routes/materialGrants'
import instrumentAuthorizationRoutes from './routes/instrumentAuthorizations'
import assetRoutes, { publicAssetRouter } from './routes/assets'
import relationalProductRoutes from './modules/assessment-relational/product.routes'
import organizationRoutes from './modules/organization/organization.routes'

const app = express()

// 创建 HTTP 服务器
const server = createServer((req, res) => {
  recordNodeRequestCallback(req)
  app(req, res)
})
// Keep idle keep-alive sockets open longer than reverse-proxy upstream reuse
// windows (typically 60s) to avoid Nginx/Node half-close 502 races.
server.keepAliveTimeout = configuredInteger('HTTP_KEEP_ALIVE_TIMEOUT_MS', 65_000)
server.headersTimeout = Math.max(
  server.keepAliveTimeout + 1_000,
  configuredInteger('HTTP_HEADERS_TIMEOUT_MS', 66_000),
)

app.use(requestObservabilityMiddleware)

// 信任反向代理 - hop 数由部署拓扑显式配置，避免错误解析客户端 IP。
app.set('trust proxy', config.trustProxyHops)

// 禁用 API 缓存 - 确保数据实时更新
app.set('etag', false)
app.use(requestId)
app.use((req, res, next) => {
  // 对 API 请求禁用缓存
  if (req.path.startsWith('/api')) {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
    res.set('Pragma', 'no-cache')
    res.set('Expires', '0')
  }
  next()
})

// 中间件
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}))
app.use(cors({ origin: config.corsOrigin, credentials: true }))
app.post('/api/security/csp-report', createRedisRateLimiter({ name: 'csp_report', limit: 600, windowSeconds: 900 }), express.json({ type: 'application/csp-report', limit: '8kb' }), recordCspReport)
const jsonBodyParser = express.json({ limit: '2mb' })
const urlencodedBodyParser = express.urlencoded({ extended: true, limit: '1mb' })
app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint()
  jsonBodyParser(req, res, (error) => {
    const endedAt = process.hrtime.bigint()
    const method = String(req.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      recordRequestPhase(
        'request_body_receive_parse',
        Number(endedAt - startedAt) / 1_000_000,
        startedAt,
        endedAt,
      )
    }
    if (error) {
      next(error)
      return
    }
    next()
  })
})
app.use((req, res, next) => {
  // json parser already consumed JSON bodies; urlencoded only runs for form posts.
  if (req.is('application/json')) {
    next()
    return
  }
  const startedAt = process.hrtime.bigint()
  urlencodedBodyParser(req, res, (error) => {
    const endedAt = process.hrtime.bigint()
    const method = String(req.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && req.is('application/x-www-form-urlencoded')) {
      recordRequestPhase(
        'request_body_receive_parse',
        Number(endedAt - startedAt) / 1_000_000,
        startedAt,
        endedAt,
      )
    }
    next(error)
  })
})
app.use('/api', csrfProtection)

// 静态文件服务 - 使用绝对路径
logger.info('[Server] Static files configured', { uploadDir: config.uploadDir })
app.use('/uploads', legacyUploadGuard(config.legacyUploadsEnabled), express.static(config.uploadDir, {
  dotfiles: 'ignore',
  maxAge: '7d',
  immutable: true
}))

// 健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

app.get('/ready', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    const socketRedisState = socketService.getRedisState()
    const socketReady = socketRedisState !== 'failed' || !config.socketRedisRequired
    const cacheRedisState = cacheService.getStatus().connected ? 'ready' : 'failed'
    const cacheRedisReady = cacheRedisState === 'ready' || config.nodeEnv !== 'production'
    if (!socketReady || !cacheRedisReady) {
      return res.status(503).json({
        status: 'unready',
        dependencies: {
          database: 'ready',
          socketRedis: socketRedisState,
          cacheRedis: cacheRedisState,
        },
        timestamp: new Date().toISOString(),
      })
    }
    res.json({
      status: 'ok',
      dependencies: {
        database: 'ready',
        socketRedis: socketRedisState,
        cacheRedis: cacheRedisState,
      },
      timestamp: new Date().toISOString(),
    })
  } catch {
    res.status(503).json({ status: 'unready', dependencies: { database: 'failed' }, timestamp: new Date().toISOString() })
  }
})

// Prometheus-compatible process metrics.  The backend is only reachable from
// the Compose network in production; the endpoint intentionally contains no
// request payload, account, or assessment data.
const queueMetricLines = createQueueMetricSampler({ export: exportQueue, image: imageQueue, video: videoQueue })
app.get('/metrics', async (_req, res) => {
  const lines = [
    ...runtimeMetricLines(),
    ...cspMetricLines(),
    ...await prismaPoolMetricLines(prisma),
    ...await queueMetricLines(),
    `ptool_cache_redis_connected ${cacheService.getStatus().connected ? 1 : 0}`,
    ...await postgresActivityMetricLines(prisma),
    '# HELP ptool_socket_redis_state Socket Redis adapter state (1 for current state).',
    '# TYPE ptool_socket_redis_state gauge',
    `ptool_socket_redis_state{state="ready"} ${socketService.getRedisState() === 'ready' ? 1 : 0}`,
    `ptool_socket_redis_state{state="degraded"} ${socketService.getRedisState() === 'degraded' ? 1 : 0}`,
    `ptool_socket_redis_state{state="failed"} ${socketService.getRedisState() === 'failed' ? 1 : 0}`,
  ]
  const backupStatusFile = process.env.BACKUP_STATUS_FILE
  if (backupStatusFile) {
    try {
      const timestamp = Number(require('fs').readFileSync(backupStatusFile, 'utf8').trim())
      if (Number.isFinite(timestamp) && timestamp > 0) {
        lines.push('# HELP ptool_backup_last_success_timestamp_seconds Unix timestamp of the last verified backup.')
        lines.push('# TYPE ptool_backup_last_success_timestamp_seconds gauge')
        lines.push(`ptool_backup_last_success_timestamp_seconds ${timestamp}`)
      }
    } catch {
      // Missing status is intentionally left visible to Prometheus as absent.
    }
  }
  res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8').send(`${lines.join('\n')}\n`)
})

// Runtime capabilities (public; backend flag is the source of truth)
app.use('/api/capabilities', capabilitiesRoutes)

// API 路由
app.use('/api/admin/legacy-archive', legacyArchiveRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/admin/training', trainingAdminRouter)
app.use('/api/admin/security', adminSecurityRouter)
app.use('/api/admin/permissions', adminPermissionsRouter)
app.use('/api/admin/tool-catalog-tags', adminToolCatalogRouter)
app.use('/api/training/reference-governance',formalReferenceRouter)
app.use('/api/training/scale-library-governance',trainingScaleLibraryGovernanceRouter)
const surveyFeatureGuard: express.RequestHandler = (_req,res,next) => {
  if (process.env.SURVEY_WORKSPACE_ENABLED !== 'true') return res.status(404).json({code:-1,message:'Survey 尚未启用',data:null})
  next()
}
validateSurveyStartupConfig()
app.use('/api/survey', surveyFeatureGuard, surveyOriginGuard)
app.use('/api/survey/reference-governance',surveyFormalReferenceRouter)
app.use('/api/survey/scale-library-governance',surveyScaleLibraryGovernanceRouter)
app.use('/api/survey/auth', surveyAuthRouter)
app.use('/api/survey/tool-library', surveyToolLibraryRouter)
app.use('/api/survey/tool-media', surveyToolMediaRouter)
app.use('/api/survey/media-library', surveyMaterialLibraryRouter)
app.use('/api/survey/projects', surveyBuilderRouter)
app.use('/api/survey/projects', surveyReportDraftsRouter)
app.use('/api/survey/projects', surveyMediaRouter)
app.use('/api/survey/projects', surveyWavesRouter)
app.use('/api/survey/projects', surveyAnalyticsRouter)
app.use('/api/survey/projects', surveyExportsRouter)
const publicSurveyFeatureGuard: express.RequestHandler = (_req,res,next)=>{
  if(process.env.SURVEY_WORKSPACE_ENABLED!=='true'||process.env.SURVEY_PUBLICATION_ENABLED!=='true')
    return res.status(404).json({code:-1,message:'Survey 研究采集尚未启用',data:null})
  next()
}
app.use('/api/public/survey', publicSurveyFeatureGuard, surveyOriginGuard, publicSurveyRouter)
app.use('/api/survey/projects', surveyProjectsRouter)
// Shared tool governance also serves Training while Survey collection is off.
// Each router retains its own current authority, source ACL and MFA checks.
app.use('/api/platform/survey-system',surveyFeatureGuard,platformSurveyOriginGuard,surveySystemDataRouter)
app.use('/api/platform/survey-tools',platformSurveyOriginGuard,surveyGovernedToolsRouter)
app.use('/api/platform/survey-tool-use',surveyFeatureGuard,platformSurveyOriginGuard,surveyGovernedUseRouter)
app.use('/api/survey/governed-projects',surveyFeatureGuard,surveyGovernedResearcherRouter)
app.use('/api/platform/survey-standard',platformSurveyOriginGuard,surveyStandardTripletRouter)
// Survey recipient lookup and grant management belong to the research workspace.
app.use(['/api/platform/survey-library/entries','/api/platform/survey-library/grants'],surveyFeatureGuard)
app.use('/api/platform/survey-library',platformSurveyOriginGuard,surveyLibraryAdminRouter)
app.use('/api/platform/survey', surveyFeatureGuard, platformSurveyOriginGuard, surveyPlatformRouter)
const huiteacherFeatureGuard: express.RequestHandler = (_req,res,next)=>{
  if(process.env.HUITEACHER_WORKSPACE_ENABLED!=='true')
    return res.status(404).json({code:-1,message:'Huiteacher 尚未启用',data:null})
  next()
}
app.use('/api/huiteacher',huiteacherFeatureGuard,huiteacherOriginGuard)
app.use('/api/huiteacher/auth',huiteacherAuthRoutes)
app.use('/api/huiteacher',huiteacherAdmissionRoutes)
app.use('/api/huiteacher',huiteacherStaffInviteRoutes)
app.use('/api/huiteacher',huiteacherExpertRegistrationRoutes)
app.use('/api/huiteacher',huiteacherOrganizationRoutes)
app.use('/api/huiteacher',huiteacherEvaluationRoutes)
app.use('/api/huiteacher',huiteacherFormsRoutes)
app.use('/api/huiteacher',huiteacherRunRoutes)
app.use('/api/huiteacher',huiteacherFormRuntimeRoutes)
app.use('/api/huiteacher',huiteacherPrivateFormRuntimeRoutes)
app.use('/api/huiteacher',huiteacherGroupReportRoutes)
app.use('/api/huiteacher',huiteacherGroupLongitudinalRoutes)
app.use('/api/huiteacher',huiteacherScaleRuntimeRoutes)
app.use('/api/huiteacher',createTeacherAssessmentRuntimeRouter(teacherAssessmentRuntimeSource))
app.use('/api/huiteacher/student-assessments',createTeacherAssessmentRuntimeRouter(teacherAssessmentRuntimeSource,undefined,'STUDENT_EVALUATION'))
app.use('/api/huiteacher/field-assessments',fieldCompositionRoutes)
app.use('/api/huiteacher',educationTeacherScaleReportRouter)
app.use('/api/huiteacher',educationTeacherAssessmentReportRouter)
app.use('/api/huiteacher',huiteacherPersonalScaleRoutes)
app.use('/api/huiteacher',huiteacherObserverRoutes)
app.use('/api/huiteacher',huiteacherConsensusRoutes)
app.use('/api/huiteacher',huiteacherFieldFormRoutes)
app.use('/api/huiteacher',huiteacherFieldFeedbackRoutes)
app.use('/api/huiteacher',huiteacherStudentEvaluationRoutes)
app.use('/api/huiteacher',huiteacherImprovementRoutes)
app.use('/api/huiteacher',teacherReportPrivacyRoutes)
app.use('/api/platform/education',platformEducationRoutes)
app.use('/api/campus', schoolOriginGuard)
app.use('/api/campus/auth', campusAuthRoutes)
app.use('/api/campus/math-support', mathSupportSchoolSettingsRouter)
app.use('/api/campus/math-support', mathSupportSchoolRouter)
app.use('/api/campus', campusAdmissionRoutes)
app.use('/api/campus', campusStaffRoutes)
app.use('/api/campus', campusPersonnelRoutes)
app.use('/api/campus', campusOrganizationRoutes)
app.use('/api/campus', campusRecoveryRoutes)
app.use('/api/campus', campusActivityRoutes)
app.use('/api/campus', campusActivityRunRoutes)
app.use('/api/campus', campusParentRoutes)
app.use('/api/campus', campusReportRoutes)
app.use('/api/campus', campusReportPrivacyRoutes)
app.use('/api/campus', campusPeerRoutes)
app.use('/api/campus', campusCompositeRoutes)
app.use('/api/campus', educationSchoolScaleReportRouter)
app.use('/api/campus', educationSchoolAssessmentReportRouter)
app.use('/api/parent-links', parentLinksRouter)
app.use('/api/parents', parentsRouter)
app.use('/api/parent-accounts', parentAccountsRouter)
app.use('/api/platform-users', platformUsersRouter)
app.use('/api/parent-report-publications',parentPublicationRouter)
app.use('/api/mobile/classrooms', classroomRuntimeRouter)
app.use('/api/mobile/assessment-runtime', assessmentRuntimeRouter)
app.use('/api/mobile', mobileRouter)
app.use('/api/parent-tool-policies', parentToolPolicyRouter)
app.use('/api/users', userRoutes)
app.use('/api/organization-invitations', organizationInvitationsRouter)
app.use('/api/organizations', organizationRoutes)
app.use('/api/my-assessments', assessmentInboxRoutes)
app.use('/api/admin/material-grants', authenticate, requireAdmin, materialGrantRoutes)
app.use('/api/training-workspace', trainingWorkspaceRoutes)
app.use('/api/admin/instrument-authorizations', authenticate, requireAdmin, instrumentAuthorizationRoutes)
app.use('/api/courses', courseRoutes)
app.use('/api/assignments', assignmentRoutes)
app.use('/api/checkins', checkinRoutes)
app.use('/api/videos', videoRoutes)
app.use('/api/teacher-codes', teacherCodeRoutes)
app.use('/api/uploads', uploadRoutes)
app.use('/api/scales', scaleRoutes)
app.use('/api/scale-library', scaleLibraryRoutes)
app.use('/api/situational/authoring', sjtAuthoringRoutes)
app.use('/api/teacher/situational', sjtTeacherParticipationRoutes)
app.use('/api/teacher/math-support/self', createMathSupportSelfRouter('TEACHER'))
app.use('/api/training/math-support/self', createMathSupportSelfRouter('TRAINING'))
app.use('/api/situational', situationalRoutes)
app.use('/api/questionnaires', questionnaireRoutes)
app.use('/api/questionnaire-products', questionnaireProductRoutes)
app.use('/api/bundle-products', bundleProductRoutes)
app.use('/api/child-cognitive-control', childCrossMethodRoutes)
app.use('/api/documents', documentRoutes)
app.use('/api/assets', assetRoutes)
app.use('/api/public/assets', publicAssetRouter)
// 泛化问卷路由（新增）

app.use('/api/general-questionnaires', generalQuestionnaireRoutes)
// 综合测评：将量表、表单和认知任务放入同一完成容器；公开入口不要求登录。
app.use('/api/composite-assessments', compositeRoutes)
app.use('/api/relational-assessments', relationalProductRoutes)
app.use('/api/anonymous-studies', anonymousStudyRouter)
app.use('/api/public/anonymous-studies', ...publicAssessmentRateLimiters, publicAnonymousStudyRouter)
app.use('/api/public/composite-assessments', ...publicAssessmentRateLimiters, compositePublicRoutes)
// 课堂互动路由（新增）
app.use('/api/classrooms', classroomRoutes)

// Keep authorized historical reads and accepted submissions reachable.
// New authoring/session admission is guarded in the shared services.
app.use('/api/cognitive', cognitiveRoutes)
app.use('/api/public/cognitive', ...publicAssessmentRateLimiters, cognitivePublicRoutes)

app.use('/api/public', ...publicAssessmentRateLimiters, publicRoutes)

// 404 处理
app.use(notFoundHandler)

// 错误处理
app.use(errorHandler)

// The HTTP listener is deliberately started only after required dependencies
// have initialized. This keeps PM2/Docker from declaring a process ready while
// classroom broadcasts are silently running without cross-process delivery.
let stopCheckinSchedules: (() => void) | null = null
let stopToolQuotaSettlement: (() => void) | null = null
let stopCheckinUploadCleanup: (() => Promise<void>) | null = null
let exportCleanupTimer: ReturnType<typeof setInterval> | null = null
let submissionReceiptCleanupTimer: ReturnType<typeof setInterval> | null = null
let serverListening = false
let shutdownStarted = false

const gracefulShutdown = async (signal: string, exitCode = 0) => {
  if (shutdownStarted) return
  shutdownStarted = true
  stopCheckinSchedules?.()
  stopToolQuotaSettlement?.()
  const uploadCleanupDrain = stopCheckinUploadCleanup?.()
  if (exportCleanupTimer) clearInterval(exportCleanupTimer)
  if (submissionReceiptCleanupTimer) clearInterval(submissionReceiptCleanupTimer)
  logger.info(`${signal} signal received: closing HTTP server`)
  
  // 设置强制退出超时（5秒）
  const forceExit = setTimeout(() => {
    logger.warn('⚠️  Forced exit after timeout')
    process.exit(exitCode || 1)
  }, 5000)
  
  if (serverListening) {
    await new Promise<void>((resolve) => {
      server.close((error) => {
        if (error) logger.warn('关闭 HTTP server 时发生错误', error)
        else logger.info('HTTP server closed')
        serverListening = false
        resolve()
      })
    })
  }

  // Keep Prisma available for the tracked sweep. The existing five-second hard
  // shutdown deadline still applies; it is not a guarantee of durable blob deletion.
  await uploadCleanupDrain

  await Promise.allSettled([
    socketService.close(),
    closeQueues(),
    cacheService.close(),
    prisma.$disconnect(),
  ])
  clearTimeout(forceExit)
  process.exit(exitCode)
}

process.on('SIGTERM', () => { void gracefulShutdown('SIGTERM') })
process.on('SIGINT', () => { void gracefulShutdown('SIGINT') })
process.on('uncaughtException', (err) => {
  logger.error('未捕获异常，服务将退出', err)
  void gracefulShutdown('uncaughtException', 1)
})
process.on('unhandledRejection', (reason) => {
  logger.error('未处理的 Promise rejection，服务将退出', reason)
  void gracefulShutdown('unhandledRejection', 1)
})

const startServer = async (): Promise<void> => {
  if (config.nodeEnv === 'production' && !config.assetMigrationComplete) {
    throw new Error('ASSET_MIGRATION_COMPLETE=true is required before starting production')
  }
  await socketService.initialize(server)

  // 初始化课堂 Socket.IO 事件处理器
  classroomSocketHandler.initialize()
  logger.info('课堂 Socket.IO 事件处理器已初始化')

  // Login and course-code verification fail closed when CacheService Redis is
  // unavailable.  Initialize it before opening the HTTP listener and make
  // production startup fail closed; initialize() itself catches connection
  // errors, so the explicit status check is required as well.
  await cacheService.initialize()
  if (config.nodeEnv === 'production' && !cacheService.getStatus().connected) {
    throw new Error('CacheService Redis 初始化失败，生产环境拒绝接收流量')
  }

  // Video/image/export consumers share this process Prisma pool. Skip them on
  // assessment-only or test processes so FINAL_ONLY submit is not queued behind
  // stale-video reconciliation. Producers still enqueue through config/queue.
  logger.info('Effective runtime resource config', effectiveRuntimeResourceConfig())
  await startBackgroundWorkers(config.backgroundWorkersEnabled)
  // Lightweight durable publication is independent of heavy media/export consumers.
  stopCheckinSchedules = startCheckinScheduleScheduler()
  stopToolQuotaSettlement = startToolLicenseSettlement(cause =>
    logger.warn('工具授权额度结算失败', { errorType: cause instanceof Error ? cause.name : 'unknown' }))
  const uploadCleanupConfig = resolveCheckinUploadCleanupConfig()
  stopCheckinUploadCleanup = startCheckinUploadCleanupScheduler(
    () => cleanupStalePublicUploadAssets(uploadCleanupConfig.batchSize),
    uploadCleanupConfig,
    cause => logger.warn('过期上传暂存清理失败', { errorType: cause instanceof Error ? cause.name : 'unknown' }),
  )

  // ExportArtifact cleanup is metadata-driven: only exact expired objects are
  // removed, never an exploratory directory scan. Keep one bounded hourly task
  // per backend process and make shutdown cancel it.
  exportCleanupTimer = setInterval(() => {
    void cleanupStaleUploadDirectories()
    void cleanupExpiredTrainingCheckpoints().then(cleared=>{
      if(cleared)logger.info('过期 Training 加密临时存档已清除',{cleared})
    }).catch(e=>logger.warn('Training 临时存档清理失败',e))
    void cleanupExpiredSurveyCheckpoints().then(removed=>{
      if(removed)logger.info('过期 Survey 加密临时存档已清除',{removed})
    }).catch(e=>logger.warn('Survey 临时存档清理失败',e))
    void cleanupExpiredSurveyExportTickets().then((removed)=>{
      if(removed)logger.info('过期 Survey 加密数据导出凭据已清除',{removed})
    }).catch(e=>logger.warn('Survey 导出凭据清理失败',e))
    void cleanupExpiredExportArtifacts().then((result) => {
      if (result.deletedArtifacts > 0 || result.invalidPaths > 0) {
        logger.info('过期导出产物清理完成', result)
      }
    }).catch((err) => logger.warn('过期导出产物清理失败', err))
  }, 60 * 60 * 1000)
  exportCleanupTimer.unref?.()

  // Idempotency keys are retained for a bounded retry window. Cleanup is
  // metadata-only and runs on every backend instance; the indexed createdAt
  // predicate keeps the query bounded as the tables grow.
  const cleanupSubmissionReceipts = () => {
    void cleanupExpiredSubmissionIdempotencyReceipts().then((result) => {
      if (result.assignment > 0 || result.checkin > 0) {
        logger.info('过期提交幂等回执清理完成', result)
      }
    }).catch((err) => logger.warn('过期提交幂等回执清理失败', err))
  }
  cleanupSubmissionReceipts()
  submissionReceiptCleanupTimer = setInterval(cleanupSubmissionReceipts, 60 * 60 * 1000)
  submissionReceiptCleanupTimer.unref?.()

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      serverListening = true
      warmPasswordVerificationPool()
      logger.info(`🚀 Server running on port ${config.port}`)
      logger.info(`📁 Upload directory: ${config.uploadDir}`)
      logger.info(`📁 Upload directory absolute: ${require('path').resolve(config.uploadDir)}`)
      logger.info(`🌐 Environment: ${config.nodeEnv}`)
      logger.info(`🔌 Socket.IO enabled`)

      // 通知 PM2 进程已就绪（配合 wait_ready 配置）
      if (process.send) {
        process.send('ready')
        logger.info('✅ PM2 ready signal sent')
      }
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(config.port)
  })
}

void startServer().catch((error) => {
  logger.error('服务启动失败，进程将退出', error)
  void gracefulShutdown('startup failure', 1)
})
