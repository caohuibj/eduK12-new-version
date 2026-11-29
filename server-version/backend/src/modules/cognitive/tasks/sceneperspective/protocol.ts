export type Side = 'south' | 'east' | 'north' | 'west'
export type ObjectKind = 'ball' | 'cone' | 'cube'
export type Landmark = { kind: ObjectKind; x: number; z: number }
export type Item = { id: string; target: Side; objects: Landmark[]; options: Side[] }
export const sides: Side[] = ['south', 'east', 'north', 'west']
export const angle = (s: Side) => (s === 'south' ? 0 : s === 'north' ? 180 : 90)
export const answerFor = (i: Item) => i.options.indexOf(i.target)
export const selfChoice = (i: Item) => i.options.indexOf('south')
export function cameraCoordinates(object: Landmark, side: Side): [number, number] {
  switch (side) {
    case 'south':
      return [object.x, object.z]
    case 'east':
      return [object.z, -object.x]
    case 'north':
      return [-object.x, -object.z]
    case 'west':
      return [-object.z, object.x]
  }
}
export function practiceRound(round: number): Item[] {
  if (round === 0) return practiceItems
  return practiceItems.map((item, i) => ({
    ...item,
    id: item.id + '-' + round,
    objects: item.objects.map((o, j) => ({ ...o, kind: item.objects[(j + round) % 3].kind })),
    options: item.options.map((_, j) => item.options[(j + round + i) % 4]),
  }))
}
function random(seed: string) {
  let state = 2166136261
  for (const ch of seed) state = Math.imul(state ^ ch.charCodeAt(0), 16777619) >>> 0
  state ||= 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}
function shuffled<T>(values: readonly T[], seed: string): T[] {
  const next = random(seed),
    out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function landmarks(seed: string): Landmark[] {
  const kinds = shuffled<ObjectKind>(['ball', 'cone', 'cube'], seed + ':shapes')
  const depths = shuffled([-1.4, 0, 1.4], seed + ':depth'),
    noise = random(seed + ':offset')
  // All x and z positions remain separated, even after perspective projection.
  return kinds.map((kind, i) => ({
    kind,
    x: Math.round(([-1.4, 0, 1.4][i] + (noise() - 0.5) * 0.36) * 100) / 100,
    z: Math.round((depths[i] + (noise() - 0.5) * 0.36) * 100) / 100,
  }))
}
export const practiceItems: Item[] = [
  {
    id: 'demo-self',
    target: 'south',
    objects: [
      { kind: 'ball', x: -1.4, z: 0.1 },
      { kind: 'cube', x: 0, z: 1.4 },
      { kind: 'cone', x: 1.4, z: -1.4 },
    ],
    options: ['east', 'south', 'north', 'west'],
  },
  {
    id: 'demo-side',
    target: 'east',
    objects: [
      { kind: 'ball', x: 1.4, z: 0.1 },
      { kind: 'cube', x: 0, z: -1.4 },
      { kind: 'cone', x: -1.4, z: 1.4 },
    ],
    options: ['north', 'west', 'east', 'south'],
  },
  {
    id: 'demo-opposite',
    target: 'north',
    objects: [
      { kind: 'ball', x: 0.1, z: -1.4 },
      { kind: 'cube', x: -1.4, z: 1.4 },
      { kind: 'cone', x: 1.4, z: 0.1 },
    ],
    options: ['north', 'south', 'east', 'west'],
  },
]
export function formalItems(seed: string, total: number): Item[] {
  if (!seed || ![8, 16, 32].includes(total)) throw Error('Invalid scene perspective schedule')
  const identity = shuffled(sides, seed + ':latin')
  const result: Item[] = []
  for (let block = 0; block < total / 4; block++) {
    const rows = sides.map((target) => {
      const id = 'scene-' + block + '-' + target
      const objects = landmarks(seed + ':' + id),
        targetIndex = (identity.indexOf(target) + block) % 4
      const options = shuffled(
        sides.filter((s) => s !== target),
        seed + ':choices:' + id,
      )
      options.splice(targetIndex, 0, target)
      // Bind the geometry and option ordering when the same slot is drawn with a different seed.
      const signature =
        objects.map((o) => o.kind + ':' + o.x + ':' + o.z).join('_') + '_' + options.map((s) => s[0]).join('')
      return { id: id + '_' + signature, target, objects, options }
    })
    result.push(...shuffled(rows, seed + ':block:' + block))
  }
  return result
}
