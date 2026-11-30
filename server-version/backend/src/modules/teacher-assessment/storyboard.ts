import { z } from 'zod'

const point = z.object({ x: z.number().finite(), y: z.number().finite() })
const actor = z.object({ name: z.string(), position: point, speech: z.string() })
const frame = z.object({ frameId: z.string(), caption: z.string(), teacher: actor,
  students: z.array(actor.extend({ action: z.string() })), asset: z.string() })
const storyboard = z.object({
  itemId: z.string().regex(/^B-OBS-0[1-6]$/), moduleId: z.literal('B-OBS'), type: z.literal('FRAME_SEQUENCE_OPEN'),
  stem: z.string().min(1), targetSeconds: z.number().positive(),
  stimulus: z.object({ task: z.string(), canvas: z.object({ width: z.number().positive(), height: z.number().positive() }),
    frames: z.array(frame).length(4), altText: z.string().min(1) }),
  responseFields: z.array(z.object({ id: z.string(), prompt: z.string(), maxLength: z.number().int().positive().max(2000) })).length(4),
})

// Zod strips unknown author fields at every level, including options/actors added in later formats.
export function projectStoryboard(value: unknown) {
  const delivery = storyboard.parse(value)
  for (const [index, f] of delivery.stimulus.frames.entries()) {
    if (f.frameId !== delivery.itemId + '-F' + (index + 1) || f.asset !== 'assets/' + f.frameId + '.svg') {
      throw new Error('INVALID_STORYBOARD_FRAME: ' + delivery.itemId)
    }
  }
  if (new Set(delivery.responseFields.map(field => field.id)).size !== delivery.responseFields.length) {
    throw new Error('DUPLICATE_STORYBOARD_FIELD: ' + delivery.itemId)
  }
  return delivery
}
