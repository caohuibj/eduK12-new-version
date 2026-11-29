'use strict'
// Synthetic participant uses only the words, pictures, prices and water levels actually presented.
function participant(task) {
  const seen = new Map(),
    associations = new Map(),
    trainingAnswers = {
      '先判断，再报信心': '在本组学习页见过它',
      '预测的是哪件事？': '稍后只看线索能否想起搭档',
      '自选轮怎样使用重学时间？': '自己选要再看的一对词',
      '哪种组合买得起？': '一颗星加一片叶',
      '选择后要做什么？': '实际完成刚选的工作',
      '探索时怎样看旋钮的作用？': '试动一个旋钮，看两池下一刻的变化',
      '认出本组学过的图以后做什么？': '选择学习时的图册',
    }
  let index = 0,
    mistake = false,
    album = '',
    worlds = Array.from({ length: 8 }, (_, i) => i),
    previous = null,
    lastMove = null
  const moves = ['旋钮甲加一', '旋钮甲减一', '旋钮乙加一', '旋钮乙减一', '两个旋钮不动']
  function advance(code, levels, move) {
    const x = code % 2,
      y = 1 - x,
      n = [...levels]
    if (move === 0 || move === 1) n[x] += (move === 0 ? 1 : -1) * (code & 2 ? -1 : 1)
    if (move === 2 || move === 3) n[y] += (move === 2 ? 1 : -1) * (code & 4 ? -1 : 1)
    if (levels[x] >= 4) n[y]++
    return n.map((v) => Math.min(6, Math.max(0, v)))
  }
  return function decide({ title, text, picture, options }) {
    if (trainingAnswers[title]) return trainingAnswers[title]
    if (title === '记住这个词') {
      seen.set(text, true)
      return null
    }
    if (title === '本组学习时见过这个词吗？') {
      mistake = index++ % 3 === 0
      return seen.has(text) !== mistake ? '见过' : '没见过'
    }
    if (title === '刚才的判断，你有多大把握？') return mistake ? '很没把握' : '很有把握'
    if (title === '记住这对词' || title === '再次学习') {
      const [cue, word] = text.split(' — ')
      associations.set(cue, word)
      return null
    }
    if (title === '稍后能想起它的配对词吗？')
      return [...associations.keys()].indexOf(text) % 2 === 0 ? '很有把握' : '很没把握'
    if (title === '它的配对词是什么？')
      return [...associations.keys()].indexOf(text) % 2 === 0 ? associations.get(text) : ''
    if (title === '第一次回忆') return ''
    if (title === '最后一次回忆') return associations.get(text)
    if (title === '选一对重学') return options[0]
    if (title.startsWith('收录在')) {
      seen.set(picture, title.slice(3))
      return null
    }
    if (title === '本组见过这张图吗？') {
      album = seen.get(picture)
      return album ? '见过' : '没见过'
    }
    if (title === '它当时在哪本图册？') return album
    if (title === '选你最想要的组合') {
      const numbers = (o) => o.match(/\d+/g).map(Number)
      return [...options].sort((a, b) => numbers(b)[0] - numbers(a)[0] || numbers(b)[1] - numbers(a)[1])[0]
    }
    if (title === '选择本轮工作') {
      const high = options.find((o) => o.includes('交替规则'))
      return high.includes('2 分') ? options.find((o) => o.includes('固定规则')) : high
    }
    if (title === '判断大小') return Number(text) > 5 ? '比五大' : '比五小'
    if (title === '判断奇偶') return Number(text) % 2 ? '奇数' : '偶数'
    if (title === '探索两池的规律' || title === '探索结束') {
      const state = text.match(/\d+/g).slice(0, 2).map(Number)
      if (previous) worlds = worlds.filter((w) => advance(w, previous, lastMove).join() === state.join())
      if (title === '探索结束') return options[0]
      previous = state
      lastMove = [0, 1, 2, 3, 4, 4][index++]
      return moves[lastMove]
    }
    if (title.startsWith('单独把旋钮')) {
      const w = worlds[0],
        a = title.includes('甲'),
        p = a ? w % 2 : 1 - (w % 2)
      return ['蓝池', '橙池'][p] + ((a ? w & 2 : w & 4) ? '下降' : '上升')
    }
    if (title === '哪条规律最符合延迟变化？') return options[worlds[0] % 2]
    if (title === '调节两池达到目标') {
      const [x, y, a, b, left] = text.match(/\d+/g).map(Number)
      if (x === a && y === b) return '结束调节'
      const queue = [[[x, y], []]]
      while (queue.length) {
        const [state, path] = queue.shift()
        if (path.length >= left) continue
        for (let m = 0; m < 5; m++) {
          const n = advance(worlds[0], state, m),
            route = [...path, m]
          if (n[0] === a && n[1] === b) return moves[route[0]]
          queue.push([n, route])
        }
      }
      return '结束调节'
    }
    return options[0] ?? null
  }
}
module.exports = { participant }
