import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectResourceContract, inspectUnchangedProductionRelease} from './prelaunch-resource-preflight.mjs'
const fixture=()=>{
 const env={CORS_ORIGIN:'https://app.test',COOKIE_SECURE:'true',TRUST_PROXY_HOPS:'1',ASSET_MIGRATION_COMPLETE:'true',DATABASE_URL:'postgresql://u:secret@db/app',PRISMA_CONNECTION_POOL_SIZE:'10',PRISMA_POOL_TIMEOUT:'30',EXPORT_CONCURRENCY:'1',NODE_OPTIONS:'--max-old-space-size=640',BACKGROUND_WORKERS_ENABLED:'false',UNIT_SUBMIT_ADMISSION_LIMIT:'7',AGGREGATE_FINALIZATION_ADMISSION_LIMIT:'3',QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT:'8'}
 return {services:{postgres:{cpus:1,mem_limit:1073741824,command:['postgres','-c','shared_buffers=256MB','-c','max_connections=80']},redis:{cpus:.25,mem_limit:268435456,command:['redis-server','--maxmemory','128mb','--maxmemory-policy','noeviction']},backend:{cpus:1.75,mem_limit:1073741824,environment:env},worker:{cpus:.75,mem_limit:805306368,stop_grace_period:'45s',environment:{...env,NODE_OPTIONS:'--max-old-space-size=192',PRISMA_CONNECTION_POOL_SIZE:'4',BACKGROUND_WORKERS_ENABLED:'true',WORKER_SHUTDOWN_TIMEOUT_SECONDS:'30'}},frontend:{cpus:.25,mem_limit:134217728,ports:[{host_ip:'127.0.0.1'}]}}}
}
test('reports safe effective budgets including subprocess heaps/pools, never secrets',()=>{
 const report=inspectResourceContract(fixture())
 assert.equal(report.totalCpu,4);assert.equal(report.totalMemoryMiB,3200);assert.equal(report.maximumConfiguredAppConnections,18)
 assert.equal(report.capacityCertified,false);assert.ok(!JSON.stringify(report).includes('secret'))
})
test('rejects public bypass, unsafe cookies, invalid knobs and parent-child heap overcommit',()=>{
 for(const mutate of [f=>f.services.backend.ports=[{host_ip:'0.0.0.0'}],f=>f.services.backend.environment.COOKIE_SECURE='false',f=>f.services.worker.environment.NODE_OPTIONS='--max-old-space-size=384',f=>f.services.backend.environment.EXPORT_CONCURRENCY='bad',f=>f.services.backend.environment.TRUST_PROXY_HOPS='0']) {
  const f=fixture();mutate(f)
  assert.throws(()=>inspectResourceContract(f))
 }
 const f=fixture();f.services.redis.command[f.services.redis.command.length-1]='allkeys-lru';assert.throws(()=>inspectResourceContract(f))
 const g=fixture();g.services.worker.cpus=2;assert.throws(()=>inspectResourceContract(g))
})
test('capacity overlay may expose only localhost API; URL pool overrides are validated',()=>{
 const f=fixture();f.services.backend.ports=[{host_ip:'127.0.0.1'}]
 assert.throws(()=>inspectResourceContract(f));assert.doesNotThrow(()=>inspectResourceContract(f,{capacity:true}))
 f.services.backend.environment.DATABASE_URL+='?connection_limit=0';assert.throws(()=>inspectResourceContract(f,{capacity:true}))
})

const optionalAssessmentCaps=[
 'PUBLIC_ASSESSMENT_IP_GET_LIMIT','PUBLIC_ASSESSMENT_IP_FINAL_LIMIT',
 'PUBLIC_ASSESSMENT_TOKEN_GET_LIMIT','PUBLIC_ASSESSMENT_TOKEN_FINAL_LIMIT',
 'PUBLIC_ASSESSMENT_RECOVERY_GET_LIMIT','PUBLIC_ASSESSMENT_RECOVERY_FINAL_LIMIT',
]
test('accepts only omitted optional assessment caps and preserves configured resource checks',()=>{
 const f=fixture()
 for(const service of ['backend','worker']) {
  for(const cap of optionalAssessmentCaps)f.services[service].environment[cap]=''
  f.services[service].environment.PUBLIC_ASSESSMENT_EXPECTED_CLASS_SIZE='60'
 }
 const inspected=inspectResourceContract(f)
 assert.equal(inspected.totalCpu,4)
 assert.equal(inspected.maximumConfiguredAppConnections,18)
 for(const service of ['backend','worker'])for(const cap of optionalAssessmentCaps)
  assert.equal(Object.hasOwn(inspected.services[service],cap),false)
})
test('rejects invalid explicit assessment caps and unrelated empty required limits',()=>{
 for(const cap of optionalAssessmentCaps){
  for(const value of ['0','-1','not-an-integer','1.5']){
   const f=fixture()
   f.services.backend.environment[cap]=value
   assert.throws(()=>inspectResourceContract(f),new RegExp('Invalid '+cap))
  }
  const f=fixture()
  f.services.backend.environment[cap]='15'
  assert.equal(inspectResourceContract(f).services.backend[cap],15)
 }
 for(const key of ['REGISTRATION_ACCOUNT_LIMIT','EXPORT_CONCURRENCY','UNIT_SUBMIT_ADMISSION_LIMIT']){
  const f=fixture()
  f.services.backend.environment[key]=''
  assert.throws(()=>inspectResourceContract(f),new RegExp('Invalid '+key))
 }
})
test('FINAL gate limits stay within the API pool: conservative envelope passes, fallbacks fail',()=>{
 const conservative=fixture()
 const report=inspectResourceContract(conservative)
 assert.equal(report.finalGateConcurrencyTotal,18)
 assert.equal(report.services.backend.UNIT_SUBMIT_ADMISSION_LIMIT,7)
 assert.equal(report.services.backend.AGGREGATE_FINALIZATION_ADMISSION_LIMIT,3)
 assert.equal(report.services.backend.QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT,8)
 // The previous Compose fallbacks (50/20/50 vs pool 20): a single gate already exceeds the pool.
 const fallback=fixture()
 fallback.services.backend.environment.UNIT_SUBMIT_ADMISSION_LIMIT='50'
 fallback.services.backend.environment.AGGREGATE_FINALIZATION_ADMISSION_LIMIT='20'
 fallback.services.backend.environment.QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT='50'
 fallback.services.backend.environment.PRISMA_CONNECTION_POOL_SIZE='20'
 assert.throws(()=>inspectResourceContract(fallback),/FINAL admission limit exceeds Prisma pool/)
 // A single gate above the pool fails even when the total stays within 2x.
 const single=fixture()
 single.services.backend.environment.UNIT_SUBMIT_ADMISSION_LIMIT='11'
 single.services.backend.environment.AGGREGATE_FINALIZATION_ADMISSION_LIMIT='3'
 single.services.backend.environment.QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT='3'
 assert.throws(()=>inspectResourceContract(single),/FINAL admission limit exceeds Prisma pool/)
 // The total above 2x the pool fails even when every gate is within the pool.
 const total=fixture()
 total.services.backend.environment.UNIT_SUBMIT_ADMISSION_LIMIT='7'
 total.services.backend.environment.AGGREGATE_FINALIZATION_ADMISSION_LIMIT='7'
 total.services.backend.environment.QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT='7'
 assert.throws(()=>inspectResourceContract(total),/FINAL admission limits exceed twice the Prisma pool/)
 // A missing gate limit is a contract violation, not a silent code default.
 const missing=fixture()
 delete missing.services.backend.environment.QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT
 assert.throws(()=>inspectResourceContract(missing),/Missing QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT/)
})

test('worker stop grace must exceed the internal shutdown budget by 15s',()=>{
 // Defaults (45s grace vs 30s budget) pass with exactly the 15s margin.
 const defaults=inspectResourceContract(fixture())
 assert.equal(defaults.services.worker.stopGracePeriodSeconds,45)
 assert.equal(defaults.services.worker.workerShutdownTimeoutSeconds,30)
 // Raising the internal budget without raising the grace fails.
 const tight=fixture()
 tight.services.worker.environment.WORKER_SHUTDOWN_TIMEOUT_SECONDS='60'
 assert.throws(()=>inspectResourceContract(tight),/stop_grace_period must exceed WORKER_SHUTDOWN_TIMEOUT_SECONDS by at least 15s/)
 // Raising both keeps the 15s margin and passes.
 const raised=fixture()
 raised.services.worker.environment.WORKER_SHUTDOWN_TIMEOUT_SECONDS='60'
 raised.services.worker.stop_grace_period='75s'
 assert.equal(inspectResourceContract(raised).services.worker.stopGracePeriodSeconds,75)
 // Compound durations parse ('1m30s' = 90s >= 60 + 15).
 const compound=fixture()
 compound.services.worker.environment.WORKER_SHUTDOWN_TIMEOUT_SECONDS='60'
 compound.services.worker.stop_grace_period='1m30s'
 assert.equal(inspectResourceContract(compound).services.worker.stopGracePeriodSeconds,90)
 // A grace equal to the budget (zero margin) fails.
 const zero=fixture()
 zero.services.worker.stop_grace_period='30s'
 assert.throws(()=>inspectResourceContract(zero),/stop_grace_period must exceed WORKER_SHUTDOWN_TIMEOUT_SECONDS/)
 // No explicit grace falls back to the 10s Compose default and fails.
 const missing=fixture()
 delete missing.services.worker.stop_grace_period
 assert.throws(()=>inspectResourceContract(missing),/stop_grace_period must exceed WORKER_SHUTDOWN_TIMEOUT_SECONDS/)
 // An unparseable grace is a contract violation, not a silent default.
 const invalid=fixture()
 invalid.services.worker.stop_grace_period='soon'
 assert.throws(()=>inspectResourceContract(invalid),/Invalid worker stop_grace_period/)
})

test('rejects DATABASE_URL vs Prisma env pool mismatches and trickle maxConcurrent=0 black holes across backend replicas',()=>{
 const mismatch=fixture()
 mismatch.services.backend.environment.DATABASE_URL='postgresql://u:secret@db/app?connection_limit=20'
 mismatch.services.backend.environment.PRISMA_CONNECTION_POOL_SIZE='10'
 assert.throws(()=>inspectResourceContract(mismatch),/DATABASE_URL connection_limit \(20\) disagrees with PRISMA_CONNECTION_POOL_SIZE \(10\)/)

 const timeoutMismatch=fixture()
 timeoutMismatch.services.worker.environment.DATABASE_URL='postgresql://u:secret@db/app?pool_timeout=15'
 timeoutMismatch.services.worker.environment.PRISMA_POOL_TIMEOUT='30'
 assert.throws(()=>inspectResourceContract(timeoutMismatch),/DATABASE_URL pool_timeout \(15\) disagrees with PRISMA_POOL_TIMEOUT \(30\)/)

 const aligned=fixture()
 aligned.services.backend.environment.DATABASE_URL='postgresql://u:secret@db/app?connection_limit=10&pool_timeout=30'
 assert.equal(inspectResourceContract(aligned).services.backend.prismaPool,10)

 const blackHole=fixture()
 blackHole.services.backend.environment.ASSESSMENT_LOW_MEMORY_TRICKLE_ENABLED='true'
 blackHole.services.backend.environment.ASSESSMENT_START_LOW_MEMORY_MAX_CONCURRENT='0'
 assert.throws(()=>inspectResourceContract(blackHole),/ASSESSMENT_START_LOW_MEMORY_MAX_CONCURRENT/)

 const replicaBlackHole=fixture()
 replicaBlackHole.services.backend.cpus=0.9
 replicaBlackHole.services.backend.mem_limit=536870912
 replicaBlackHole.services.backend.environment.NODE_OPTIONS='--max-old-space-size=256'
 replicaBlackHole.services['backend-2']={
  cpus:0.85,
  mem_limit:536870912,
  environment:{
   ...replicaBlackHole.services.backend.environment,
   ASSESSMENT_LOW_MEMORY_TRICKLE_ENABLED:'true',
   ASSESSMENT_START_LOW_MEMORY_MAX_CONCURRENT:'0',
  },
 }
 assert.throws(()=>inspectResourceContract(replicaBlackHole),/backend-2 ASSESSMENT_LOW_MEMORY_TRICKLE_ENABLED=true/)

 replicaBlackHole.services['backend-2'].environment.ASSESSMENT_START_LOW_MEMORY_MAX_CONCURRENT='4'
 const replicaReport=inspectResourceContract(replicaBlackHole)
 assert.equal(replicaReport.services['backend-2'].prismaPool,10)
 assert.equal(replicaReport.maximumConfiguredAppConnections,28)
})

test('report-only worker with heavy consumers explicitly disabled budgets one process',()=>{
 const reportOnly=fixture()
 reportOnly.services.worker.mem_limit=536870912 // 512 MiB
 reportOnly.services.worker.environment.NODE_OPTIONS='--max-old-space-size=192 --max-semi-space-size=16'
 reportOnly.services.worker.environment.EXPORT_CONCURRENCY='1'
 // Default (heavy consumers not explicitly disabled) still budgets parent + export child (384 > 332.8 MiB) and fails.
 assert.throws(()=>inspectResourceContract(reportOnly),/worker heaps leave insufficient native\/subprocess headroom/)
 // Explicitly disabling heavy consumers via either startup gate budgets 1 copy (192 <= 332.8 MiB) and passes.
 for(const flag of ['HEAVY_PROCESSING_ENABLED','HEAVY_MAINTENANCE_IDLE_CONFIRMED']){
  const f=structuredClone(reportOnly)
  f.services.worker.environment[flag]='false'
  const report=inspectResourceContract(f)
  assert.equal(report.services.worker.heapProcessesBudgeted,1)
  assert.equal(report.maximumConfiguredAppConnections,14)
 }
 // Even a report-only worker still enforces single-process 65% heap headroom.
 const tooSmall=structuredClone(reportOnly)
 tooSmall.services.worker.environment.HEAVY_PROCESSING_ENABLED='false'
 tooSmall.services.worker.mem_limit=268435456 // 256 MiB -> 192 > 166.4 MiB
 assert.throws(()=>inspectResourceContract(tooSmall),/worker heaps leave insufficient native\/subprocess headroom/)
})

test('inspectUnchangedProductionRelease verifies zero-drift dual-API production cutover and fails closed on drift',()=>{
 const oldRev='a'.repeat(40), newRev='b'.repeat(40)
 const oldFe='sha256:'+'1'.repeat(64), oldBe='sha256:'+'2'.repeat(64)
 const newFe='sha256:'+'3'.repeat(64), newBe='sha256:'+'4'.repeat(64)
 const labels=(rev,run)=>({'org.opencontainers.image.revision':rev,'io.eduk12.release.source':rev,'io.eduk12.release.producer.run':run})
 const baseEnv={CORS_ORIGIN:'https://eduk12.top',COOKIE_SECURE:'true',TRUST_PROXY_HOPS:'2',ASSET_MIGRATION_COMPLETE:'true',DATABASE_URL:'postgresql://u:secret@postgres:5432/eduk12_prod',PRISMA_CONNECTION_POOL_SIZE:'12',PRISMA_POOL_TIMEOUT:'30',EXPORT_CONCURRENCY:'1',NODE_OPTIONS:'--max-old-space-size=384 --max-semi-space-size=16',BACKGROUND_WORKERS_ENABLED:'false',UNIT_SUBMIT_ADMISSION_LIMIT:'7',AGGREGATE_FINALIZATION_ADMISSION_LIMIT:'3',QUESTIONNAIRE_COMPLETION_ADMISSION_LIMIT:'8'}
 const baseline={
  services:{
   postgres:{cpus:2.5,mem_limit:1610612736,command:['postgres','-c','shared_buffers=256MB','-c','max_connections=60']},
   redis:{cpus:0.5,mem_limit:201326592,command:['redis-server','--maxmemory','96mb','--maxmemory-policy','noeviction']},
   backend:{cpus:2.25,mem_limit:805306368,image:oldBe,labels:labels(oldRev,'100'),environment:baseEnv},
   'backend-2':{cpus:2.25,mem_limit:805306368,image:oldBe,labels:labels(oldRev,'100'),ports:[{host_ip:'127.0.0.1',published:'18081',target:3000}],environment:baseEnv},
   worker:{cpus:0.75,mem_limit:536870912,image:oldBe,labels:labels(oldRev,'100'),stop_grace_period:'45s',environment:{...baseEnv,NODE_OPTIONS:'--max-old-space-size=192 --max-semi-space-size=16',PRISMA_CONNECTION_POOL_SIZE:'3',BACKGROUND_WORKERS_ENABLED:'true',HEAVY_PROCESSING_ENABLED:'false',HEAVY_MAINTENANCE_IDLE_CONFIRMED:'false',WORKER_SHUTDOWN_TIMEOUT_SECONDS:'30'}},
   frontend:{cpus:0.5,mem_limit:134217728,image:oldFe,labels:labels(oldRev,'100'),ports:[{host_ip:'127.0.0.1',published:'18080',target:80}]},
  },
 }
 const candidate=structuredClone(baseline)
 for(const svc of ['backend','backend-2','worker']){candidate.services[svc].image=newBe;candidate.services[svc].labels=labels(newRev,'200')}
 candidate.services.frontend.image=newFe;candidate.services.frontend.labels=labels(newRev,'200')
 const proof={frontend:{runtimeImageId:newFe},backend:{runtimeImageId:newBe}}
 const report=inspectUnchangedProductionRelease(candidate,baseline,{images:proof,revision:newRev,producerRun:'200'})
 assert.equal(report.baselinePreserved,true)
 assert.equal(report.totalCpu,8.75)
 assert.equal(report.totalMemoryMiB,3904)
 assert.equal(report.maximumConfiguredAppConnections,27)

 // Reused unchanged frontend passes when explicitly declared.
 const reused=structuredClone(candidate)
 reused.services.frontend=structuredClone(baseline.services.frontend)
 const reusedReport=inspectUnchangedProductionRelease(reused,baseline,{images:{frontend:{reuseUnchanged:true,reusedFrom:oldRev,runtimeImageId:oldFe},backend:{runtimeImageId:newBe}},revision:newRev,producerRun:'200'})
 assert.equal(reusedReport.baselinePreserved,true)

 // Any unauthorized configuration drift fails closed.
 const drifted=structuredClone(candidate)
 drifted.services.backend.cpus=2.5
 assert.throws(()=>inspectUnchangedProductionRelease(drifted,baseline,{images:proof,revision:newRev,producerRun:'200'}),/Production configuration changed beyond qualified images and release labels/)

 // Unqualified image or mismatched label fails closed.
 const badImage=structuredClone(candidate)
 badImage.services.worker.image=oldBe
 assert.throws(()=>inspectUnchangedProductionRelease(badImage,baseline,{images:proof,revision:newRev,producerRun:'200'}),/Unqualified worker image/)

 const badLabel=structuredClone(candidate)
 badLabel.services.backend.labels['io.eduk12.release.producer.run']='999'
 assert.throws(()=>inspectUnchangedProductionRelease(badLabel,baseline,{images:proof,revision:newRev,producerRun:'200'}),/Incorrect backend release identity/)

 // Non-1536 MiB PG topology is refused.
 const wrongPg=structuredClone(baseline)
 wrongPg.services.postgres.mem_limit=1073741824
 assert.throws(()=>inspectUnchangedProductionRelease(candidate,wrongPg,{images:proof,revision:newRev,producerRun:'200'}),/established one-worker \/ 1536 MiB PostgreSQL topology/)
})
