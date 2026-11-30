export type QuestionKind = 'fact' | 'goal' | 'cause'
export type Choice = 'A' | 'B' | 'C'
export type StoryForm = 'A' | 'B'

interface Question {
  id: string
  kind: QuestionKind
  prompt: string
  options: readonly [string, string, string]
  correct: Choice
  evidence: string
}

export interface Story {
  id: string
  title: string
  narration: string
  questions: readonly Question[]
}

const storyP: Story = {
  id: 'P',
  title: '压住的画',
  narration:
    '小林把几张画放在桌上，准备给大家看。有人推开门，风把最上面的一张吹到了地上。小林捡起画，把铅笔盒放在画上。过了一会儿，门又开了，桌上的画一张也没掉。',
  questions: [
    {
      id: 'P-1',
      kind: 'fact',
      prompt: '什么东西掉到了地上？',
      options: ['一张画', '一支笔', '一个盒子'],
      correct: 'A',
      evidence: '风吹落的是最上面的一张画。',
    },
    {
      id: 'P-2',
      kind: 'goal',
      prompt: '小林最早把画放在桌上，是想做什么？',
      options: ['等别人收走', '拿给大家看', '把桌子盖住'],
      correct: 'B',
      evidence: '开头说小林准备给大家看。',
    },
    {
      id: 'P-3',
      kind: 'cause',
      prompt: '第二次开门时，画为什么留在桌上？',
      options: ['门边有人接住了画', '风把画吹回了桌边', '铅笔盒把画压住了'],
      correct: 'C',
      evidence: '第二次开门前，小林已经把铅笔盒放在画上。',
    },
  ],
}

const storyA1: Story = {
  id: 'A1',
  title: '图书角的纸条',
  narration:
    '小禾在图书角摆好三个盒子，分别用来收故事书、图画书和儿歌书。她在每个盒口贴了一张写明种类的纸条。午休时，两张纸条落在地上，有人拿着书不知道该往哪儿放。小禾找来几个夹子，把原来的纸条夹在各自的盒口。下午，大家还书时都找到了该放的地方。',
  questions: [
    {
      id: 'A1-1',
      kind: 'fact',
      prompt: '午休时，什么东西落在地上？',
      options: ['两张纸条', '两本儿歌书', '两个盒子'],
      correct: 'A',
      evidence: '午休时，两张纸条落在地上。',
    },
    {
      id: 'A1-2',
      kind: 'goal',
      prompt: '小禾布置这些盒子，是为了让大家怎样还书？',
      options: ['按借书人的名字放', '按书的种类放', '按还书的时间放'],
      correct: 'B',
      evidence: '三个盒子分别接收三种书。',
    },
    {
      id: 'A1-3',
      kind: 'cause',
      prompt: '用上夹子后，大家为什么容易找对盒子？',
      options: ['盒子离还书的人更近', '书页上多了新的记号', '纸条一直留在对应盒口'],
      correct: 'C',
      evidence: '原来的困难出现在纸条掉落之后，夹子固定了原来的分类提示。',
    },
  ],
}

const storyA2: Story = {
  id: 'A2',
  title: '桌上的杯子',
  narration:
    '小川和小秋要把水送到操场边。他们把几个空杯口朝上排在托盘里。小川端着托盘一走，杯子就滑到了一起，一个还歪倒了。小秋取来一块粗布铺在托盘上，再把杯子放回原处。小川沿着刚才的路又走了一次，这回杯子都留在各自的位置上。两人这才把水倒进杯里出发。',
  questions: [
    {
      id: 'A2-1',
      kind: 'goal',
      prompt: '两人为什么在倒水之前先端着空杯走？',
      options: ['数一数要走多少步', '试试杯子能否放稳', '看看托盘能装多少水'],
      correct: 'B',
      evidence: '两次试走都用空杯，放稳以后才倒水。',
    },
    {
      id: 'A2-2',
      kind: 'cause',
      prompt: '第二次走同一条路，杯子为什么没滑到一起？',
      options: ['他们把杯里的水倒掉了', '有人一路用手扶住杯子', '托盘上多了一层粗布'],
      correct: 'C',
      evidence: '路和杯子一样，变化在于铺了粗布。',
    },
    {
      id: 'A2-3',
      kind: 'fact',
      prompt: '他们打算把水送到哪里？',
      options: ['操场边', '图书角', '教室门口'],
      correct: 'A',
      evidence: '故事开头说明了目的地。',
    },
  ],
}

const storyB1: Story = {
  id: 'B1',
  title: '树荫里的座位',
  narration:
    '小雨答应给刚跑完步的同学留两个阴凉的座位。早上，她把两张凳子放在大树下面。午后她回来一看，凳面被太阳照得发亮，树的另一边却是阴凉的。她没有去找新的凳子，只把原来的两张搬了过去。等同学们到时，那两张凳子正好都在树荫里。',
  questions: [
    {
      id: 'B1-1',
      kind: 'cause',
      prompt: '小雨午后为什么把原来的凳子搬到树的另一边？',
      options: ['原来那边已经晒到太阳了', '原来的两张凳子都坏了', '跑步的人改在另一边集合'],
      correct: 'A',
      evidence: '午后原来的位置已被太阳照到，另一边有树荫。',
    },
    {
      id: 'B1-2',
      kind: 'fact',
      prompt: '小雨早上一共放了几张凳子？',
      options: ['一张', '两张', '三张'],
      correct: 'B',
      evidence: '早上她放的是两张。',
    },
    {
      id: 'B1-3',
      kind: 'goal',
      prompt: '小雨最初答应为同学做什么？',
      options: ['数一数到场的人', '帮大家把凳子收回去', '留出阴凉的座位'],
      correct: 'C',
      evidence: '开头交代了给跑完步的同学留阴凉座位。',
    },
  ],
}

const storyB2: Story = {
  id: 'B2',
  title: '纸做的小门',
  narration:
    '小景做了一间纸房子，屋顶上还没贴好最后一张纸。他想把一张卷好的纸条放进房子里，再从小门取出来。纸条能从门口塞进去，他的手指却伸不进门口，也够不到纸条。他先从屋顶把纸条拿了出来，又沿门的两边各剪去一小条。等屋顶贴好，他从小门伸手就取到了纸条。',
  questions: [
    {
      id: 'B2-1',
      kind: 'fact',
      prompt: '第一次，小景从哪里把纸条拿了出来？',
      options: ['小门', '窗户', '屋顶'],
      correct: 'C',
      evidence: '第一次他从尚未贴好的屋顶取出纸条。',
    },
    {
      id: 'B2-2',
      kind: 'cause',
      prompt: '剪过小门后，小景为什么能伸手取到纸条？',
      options: ['门口变宽了', '纸条变长了', '屋顶变低了'],
      correct: 'A',
      evidence: '原来的门只容得下纸条，剪去两边后手指也能伸进去。',
    },
    {
      id: 'B2-3',
      kind: 'goal',
      prompt: '小景希望纸房子做好以后还能怎样取纸条？',
      options: ['从房子底下取', '从小门取', '揭开屋顶取'],
      correct: 'B',
      evidence: '开头交代了他希望从小门取出纸条。',
    },
  ],
}

export const practiceStory = storyP
export const storyForms: Record<StoryForm, readonly Story[]> = { A: [storyA1, storyA2], B: [storyB1, storyB2] }
