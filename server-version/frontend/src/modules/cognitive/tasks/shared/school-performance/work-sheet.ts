import { workBank, type WorkKey } from './work-bank'
export function workSheet(kind: WorkKey, item: number, mode: string, sample: string) {
  const bank = workBank[kind],
    prompt = bank.items[item]
  const anchors =
    kind === 'alternativeuses'
      ? '逐条判定是否可实施、是否离题或重复。只给有效且不重复的想法标用途类别和新意（0 常见，1 有具体调整，2 少见且说明可行做法）。相同功能使用同一类别名。\n本题参考：' +
        prompt.slice(1).join('；')
      : bank.dims.map((d) => d[1] + '\n' + d[2].map((a, i) => i + '  ' + a).join('\n')).join('\n\n')
  return [
    bank.title + ' · 独立评分单',
    '题本材料 ' + item + ' · ' + prompt[0],
    '采集方式 ' + mode,
    '评分人独立代码 __________    请在看到另一位评分结果之前独立完成。',
    '题目及审阅要点',
    ...prompt.slice(1),
    '去标识原作答',
    sample,
    '评分规则',
    anchors,
    '判定及理由\n\n\n',
  ].join('\n\n')
}
export function downloadSheet(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.download = '独立评分单.txt'
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
