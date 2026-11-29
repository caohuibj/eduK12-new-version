import {z} from 'zod'

export const standardAssignmentTargetSchema = z.object({
  toolKey: z.string().trim().min(1).max(300).regex(/^[^\x00-\x20\x7f]+$/),
  releaseId: z.string().guid().optional(),
})

export const standardAssignmentQueryFields = {
  toolKey: z.string().optional(),
  releaseId: z.string().optional(),
}

export function standardAssignmentTarget(input: {toolKey?: string; releaseId?: string}) {
  if (input.toolKey === undefined && input.releaseId === undefined) return undefined
  return standardAssignmentTargetSchema.parse(input)
}

export type StandardAssignmentTarget = z.output<typeof standardAssignmentTargetSchema>
