import { anchors, answerFor, type Item } from './protocol'
export const choices = ['位置合适', '位置不合适']
export function explain(item: Item) {
  const slot = { left: '左边', right: '右边', top: '上面', bottom: '下面' }
  const a = anchors[item.anchor]
  return (
    '看“' +
    a.glyph +
    '”，它在“' +
    a.example +
    '”的' +
    slot[a.slot] +
    '。这次它在' +
    slot[item.slot] +
    '，所以选「' +
    choices[answerFor(item)] +
    '」。'
  )
}
