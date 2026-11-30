import { cameraCoordinates, type Item } from './protocol'
export const choices = ['图一', '图二', '图三', '图四']
export function explain(item: Item) {
  const sorted = [...item.objects].sort(
    (a, b) => cameraCoordinates(a, item.target)[0] - cameraCoordinates(b, item.target)[0],
  )
  const names = { ball: '球', cone: '圆锥', cube: '方块' }
  const near = [...item.objects].sort(
    (a, b) => cameraCoordinates(a, item.target)[1] - cameraCoordinates(b, item.target)[1],
  )[0]
  return (
    '从相机的位置看，从左到右是' +
    sorted.map((o) => names[o.kind]).join('、') +
    '，' +
    names[near.kind] +
    '最近。这对应' +
    choices[item.options.indexOf(item.target)] +
    '。'
  )
}
