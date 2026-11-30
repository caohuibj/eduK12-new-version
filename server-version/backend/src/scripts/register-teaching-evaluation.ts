import { parseArgs } from 'node:util'
import { z } from 'zod'
import { prisma } from '../config/database'
import { listTeachingEvaluationForms } from '../modules/teaching-evaluation/bank'
import { candidateArtifact } from '../modules/teaching-evaluation/declaration'
import { registerTeachingEvaluationCandidate } from '../modules/survey/governed-tool.service'
import { teachingEvaluationRole } from '../modules/form/teaching-evaluation'

async function main() {
  const {values} = parseArgs({options: {
    grade: {type: 'string'}, subject: {type: 'string'}, role: {type: 'string'},
    all: {type: 'boolean'}, apply: {type: 'boolean'},
  }})
  const grade = z.coerce.number().int().min(1).max(12).optional().parse(values.grade)
  const subject = values.subject?.toUpperCase()
  const role = teachingEvaluationRole.optional().parse(values.role?.toUpperCase())
  const filtered = grade !== undefined || !!subject || !!role
  if (filtered === !!values.all) throw Error('使用 --all，或指定 --grade、--subject、--role。添加 --apply 才会登记为待审。')
  let matched = 0, created = 0
  for (const form of listTeachingEvaluationForms()) {
    if ((grade && form.reference.grade !== grade) || (subject && form.reference.subject !== subject) || (role && form.role !== role)) continue
    const artifact = candidateArtifact(form)
    matched++
    if (values.apply) {
      // Per-version atomic registration supports retry after an interrupted catalog batch.
      const result = await prisma.$transaction(tx => registerTeachingEvaluationCandidate(tx, artifact))
      if (result.created) created++
    }
  }
  if (!matched) throw Error('没有匹配年级、学科及角色的候选卷')
  console.log(JSON.stringify({mode: values.apply ? 'REGISTER' : 'DRY_RUN', matched, created}))
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
