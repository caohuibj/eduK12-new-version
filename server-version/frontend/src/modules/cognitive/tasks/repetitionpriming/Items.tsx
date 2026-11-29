import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { exposureMs, maxFrameGapMs, maxExposureMs, type Material } from './protocol'
import { Picture } from './Picture'

export interface StudyRecord {
  stage: 'study'
  itemId: string
  visibleMs: number
  maxGapMs: number
  interrupted: boolean
  judgment: 'yes' | 'no' | null
}
export interface TestRecord {
  stage: 'test'
  itemId: string
  interrupted: boolean
  choice: number | null
}
type Display = { visibleMs: number; maxGapMs: number; interrupted: boolean }
function Button({
  children,
  action,
  keyboardOnly = false,
  disabled = false,
  selected,
}: {
  children: ReactNode
  action: () => void
  keyboardOnly?: boolean
  disabled?: boolean
  selected?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={(e) => {
        if (!keyboardOnly || e.detail === 0) action()
      }}
    >
      {children}
    </button>
  )
}
export function StudyItem({
  item,
  onDone,
  keyboardOnly,
}: {
  item: Material
  onDone: (r: StudyRecord) => void
  keyboardOnly: boolean
}) {
  const [stage, setStage] = useState<'ready' | 'visible' | 'judgment' | 'interrupted'>('ready')
  const observation = useRef<Display>({ visibleMs: 0, maxGapMs: 0, interrupted: false })
  const area = useRef<HTMLDivElement>(null)
  const done = useRef(false)
  useLayoutEffect(() => {
    if (stage !== 'visible') return
    let frame = 0,
      first: number | null = null,
      previous: number | null = null,
      maxGap = 0,
      stopped = false
    const stop = (at: number, interrupted: boolean) => {
      if (stopped) return
      stopped = true
      // Hide synchronously at the measuring frame, before a potentially deferred React commit.
      if (area.current) area.current.style.visibility = 'hidden'
      const elapsed = first === null ? 0 : Math.max(0, at - first)
      observation.current = { visibleMs: Math.round(elapsed), maxGapMs: Math.round(maxGap), interrupted }
      setStage(interrupted ? 'interrupted' : 'judgment')
    }
    const blur = () => stop(performance.now(), true)
    const hidden = () => {
      if (document.hidden) blur()
    }
    const tick = (at: number) => {
      if (stopped) return
      const rect = area.current?.querySelector('svg')?.getBoundingClientRect()
      if (
        !rect ||
        rect.width < 80 ||
        rect.height < 65 ||
        rect.left < 0 ||
        rect.top < 0 ||
        rect.right > window.innerWidth + 1 ||
        rect.bottom > window.innerHeight + 1 ||
        document.hidden
      ) {
        stop(at, true)
        return
      }
      if (first === null) {
        first = at
        if (area.current) area.current.style.visibility = 'visible'
      }
      if (previous !== null) maxGap = Math.max(maxGap, at - previous)
      previous = at
      const elapsed = at - first
      if (maxGap > maxFrameGapMs || elapsed > maxExposureMs) stop(at, true)
      else if (elapsed >= exposureMs) stop(at, false)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [stage])
  const finish = (judgment: StudyRecord['judgment']) => {
    if (done.current) return
    done.current = true
    onDone({ stage: 'study', itemId: item.key, ...observation.current, judgment })
  }
  if (stage === 'interrupted')
    return (
      <>
        <h2>刚才的图未能完整呈现</h2>
        <p>这张图已记为中断。请回到本页，确保整张图能放进屏幕，再继续。</p>
        <Button keyboardOnly={keyboardOnly} action={() => finish(null)}>
          继续
        </Button>
      </>
    )
  if (stage === 'judgment')
    return (
      <>
        <h2>使用刚才的物品时，你通常会用双手吗？</h2>
        <p>按自己的经验选，没有标准答案。</p>
        <div className="rp-buttons">
          <Button keyboardOnly={keyboardOnly} action={() => finish('yes')}>
            通常用双手
          </Button>
          <Button keyboardOnly={keyboardOnly} action={() => finish('no')}>
            通常不用双手
          </Button>
          <Button keyboardOnly={keyboardOnly} action={() => finish(null)}>
            跳过判断
          </Button>
        </div>
      </>
    )
  return (
    <>
      <h2>看清这件物品</h2>
      <p>图会出现一会儿。留意它是什么、你通常怎样用它。</p>
      {stage === 'visible' ? (
        <div className="rp-field" ref={area} style={{ visibility: 'hidden' }}>
          <Picture object={item.key} whole />
        </div>
      ) : (
        <div className="rp-field" aria-hidden="true">
          ＋
        </div>
      )}
      {stage === 'ready' && (
        <Button keyboardOnly={keyboardOnly} action={() => setStage('visible')}>
          显示整图
        </Button>
      )}
    </>
  )
}

export function Recognize({
  item,
  options,
  onDone,
  keyboardOnly,
}: {
  item: Material
  options: string[]
  onDone: (r: TestRecord) => void
  keyboardOnly: boolean
}) {
  const [choice, setChoice] = useState<number | null | undefined>(undefined)
  const [interrupted, setInterrupted] = useState(document.hidden)
  const done = useRef(false)
  useEffect(() => {
    const blur = () => setInterrupted(true)
    const hidden = () => {
      if (document.hidden) blur()
    }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  const finish = (value: number | null) => {
    if (done.current) return
    done.current = true
    onDone({ stage: 'test', itemId: item.key, interrupted, choice: interrupted ? null : value })
  }
  if (interrupted)
    return (
      <>
        <h2>本题已中断</h2>
        <p>刚才离开了作答窗口，这张图将记为缺失。</p>
        <Button keyboardOnly={keyboardOnly} action={() => finish(null)}>
          继续
        </Button>
      </>
    )
  return (
    <>
      <h2>这些断开的线条画的是什么？</h2>
      <Picture object={item.key} />
      <div className="rp-buttons" role="group" aria-label="物品名称">
        {options.map((word, i) => (
          <Button key={word} selected={choice === i} keyboardOnly={keyboardOnly} action={() => setChoice(i)}>
            {word}
          </Button>
        ))}
      </div>
      <div className="rp-buttons">
        <Button selected={choice === -1} keyboardOnly={keyboardOnly} action={() => setChoice(-1)}>
          看过图，认不出
        </Button>
        <Button selected={choice === null} keyboardOnly={keyboardOnly} action={() => setChoice(null)}>
          跳过本题
        </Button>
      </div>
      <Button
        disabled={choice === undefined}
        keyboardOnly={keyboardOnly}
        action={() => {
          if (choice !== undefined) finish(choice)
        }}
      >
        确认选择
      </Button>
    </>
  )
}

export function Interlude({ onDone, keyboardOnly }: { onDone: () => void; keyboardOnly: boolean }) {
  const [index, setIndex] = useState(0),
    [mistake, setMistake] = useState(false)
  const moreLeft = index === 0
  const pick = (left: boolean) => {
    if (left !== moreLeft) {
      setMistake(true)
      return
    }
    setMistake(false)
    if (index === 1) onDone()
    else setIndex(1)
  }
  return (
    <>
      <h2>换一换，哪边的圆点多？</h2>
      <p>点数小练习 {index + 1} / 2。选出圆点较多的一边。</p>
      <div className="rp-buttons">
        <Button keyboardOnly={keyboardOnly} action={() => pick(true)}>
          左边 <span aria-hidden="true">{moreLeft ? '● ● ●' : '●'}</span>
        </Button>
        <Button keyboardOnly={keyboardOnly} action={() => pick(false)}>
          右边 <span aria-hidden="true">{moreLeft ? '●' : '● ● ●'}</span>
        </Button>
      </div>
      {mistake && <p role="status">再数一次，选圆点较多的一边。</p>}
    </>
  )
}
