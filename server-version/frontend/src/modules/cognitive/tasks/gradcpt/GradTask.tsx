import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { CognitiveTaskIntro, CognitiveTaskPanel } from '../shared/CognitiveTaskPresentation'
import { gradConfig, gradPracticePlans, type GradRaw, type GradInput, type GradSlot } from './classic'
import { reviewGrad } from './analysis'
import { GradCapture } from './capture'
import { loadGradAssets, type GradLoadedAssets } from './asset-loader'
import { matchesConfig, formalPlan, compact, clock, type Config, type Block } from './protocol'
import './grad.css'

type TrialView = { plan: GradSlot[]; id: string }
function Film({
  run,
  assets,
  config,
  keyboardOnly,
  onEnd,
}: {
  run: TrialView
  assets: GradLoadedAssets
  config: Config
  keyboardOnly: boolean
  onEnd: (raw: GradRaw) => void
}) {
  const bottom = useRef<HTMLImageElement>(null),
    top = useRef<HTMLImageElement>(null),
    area = useRef<HTMLButtonElement>(null),
    capture = useRef<GradCapture | null>(null)
  const end = useRef(onEnd)
  end.current = onEnd
  useLayoutEffect(() => {
    let raf = 0,
      active = true,
      previous = -1,
      lastClock = 0
    const finish = () => {
      const c = capture.current
      if (!active || !c) return
      active = false
      cancelAnimationFrame(raf)
      end.current(c.raw)
    }
    const stop = (reason: string) => {
      const c = capture.current
      if (!active || !c) return
      c.interrupt(reason, clock())
      finish()
    }
    const hidden = () => {
        if (document.hidden) stop('visibility_lost')
      },
      blur = () => stop('window_blur')
    const paint = () => {
      if (!active) return
      const now = clock()
      let c = capture.current
      if (!c) {
        c = new GradCapture(gradConfig(config.profile), run.plan, now)
        capture.current = c
      } else {
        if (now - lastClock >= run.plan[c.index].durationMs / 2) {
          c.interrupt('paint_stall', now)
          finish()
          return
        }
        c.tick(now)
      }
      lastClock = now
      if (c.done) {
        finish()
        return
      }
      if (c.index !== previous) {
        bottom.current!.src = assets.urls[run.plan[Math.max(0, c.index - 1)].image]
        top.current!.src = assets.urls[run.plan[c.index].image]
        previous = c.index
      }
      top.current!.style.opacity = String(c.opacity)
      raf = requestAnimationFrame(paint)
    }
    const key = (e: KeyboardEvent) => {
      if (
        e.code !== 'Space' &&
        !(area.current === document.activeElement && (e.code === 'Enter' || e.code === 'NumpadEnter'))
      )
        return
      e.preventDefault()
      if (capture.current && active)
        capture.current.event(
          clock(),
          e.type === 'keydown' ? 'down' : 'up',
          e.code === 'Space' ? 'key:Space' : 'focus:' + e.code,
          'keyboard',
          e.repeat,
        )
    }
    const up = (e: PointerEvent) => {
      if (!keyboardOnly && active && capture.current)
        capture.current.event(
          clock(),
          'up',
          'pointer:' + e.pointerId,
          (e.pointerType || 'mouse') as GradInput,
          false,
          e.isPrimary,
        )
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hidden)
    raf = requestAnimationFrame(paint)
    return () => {
      active = false
      cancelAnimationFrame(raf)
      capture.current = null
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [run, assets, config, keyboardOnly])
  return (
    <section className="grad-film" aria-label="连续渐变画面">
      <div className="grad-pictures" role="img" aria-label="渐变照片">
        <img ref={bottom} alt="" draggable={false} />
        <img ref={top} alt="" draggable={false} />
      </div>
      <button
        type="button"
        ref={area}
        onPointerDown={(e) => {
          if (keyboardOnly) return
          e.preventDefault()
          capture.current?.event(
            clock(),
            'down',
            'pointer:' + e.pointerId,
            (e.pointerType || 'mouse') as GradInput,
            false,
            e.isPrimary,
          )
        }}
      >
        城市反应
      </button>
      <p>{keyboardOnly ? '城市按空格，山景不按。' : '城市按空格或点按钮，山景不按。'}</p>
    </section>
  )
}
function Session({
  taskContext,
  trialIndex,
  config,
  onTrialComplete,
  onTaskComplete,
}: CognitiveTaskProps & { config: Config }) {
  const [initialIndex] = useState(trialIndex),
    [screen, setScreen] = useState('intro'),
    [assets, setAssets] = useState<GradLoadedAssets | null>(null),
    [assetError, setAssetError] = useState(false),
    [reload, setReload] = useState(0)
  const [round, setRound] = useState(0),
    [n, setN] = useState(0),
    [right, setRight] = useState(0),
    [feedback, setFeedback] = useState(''),
    [run, setRun] = useState<TrialView | null>(null)
  const pending = useRef<Block | null>(null),
    accepted = useRef(false),
    busy = useRef(false),
    mount = useRef(true)
  useEffect(() => {
    mount.current = true
    return () => {
      mount.current = false
    }
  }, [])
  useEffect(() => {
    let active = true,
      loaded: GradLoadedAssets | undefined
    setAssetError(false)
    loadGradAssets()
      .then((a) => {
        loaded = a
        if (active) setAssets(a)
        else a.release()
      })
      .catch(() => {
        if (active) setAssetError(true)
      })
    return () => {
      active = false
      loaded?.release()
    }
  }, [reload])
  async function save() {
    if (!pending.current || busy.current) return
    busy.current = true
    setScreen('saving')
    try {
      if (!accepted.current) {
        if ((await onTrialComplete(structuredClone(pending.current))) === false) throw Error('保存未确认')
        accepted.current = true
      }
      if (mount.current) {
        await onTaskComplete?.()
        if (mount.current) setScreen('done')
      }
    } catch {
      if (mount.current) setScreen('retry')
    } finally {
      busy.current = false
    }
  }
  function practice(i: number, r: number) {
    setN(i)
    setRun({
      plan: gradPracticePlans(gradConfig(config.profile), taskContext.randomSeed, r)[i],
      id: 'practice-' + r + '-' + i,
    })
    setScreen('practice')
  }
  function end(raw: GradRaw) {
    if (screen === 'practice') {
      if (raw.status === 'interrupted') {
        setFeedback('练习画面中断，请保持此页面可见。')
        setRun(null)
        setScreen('practiceRetry')
        return
      }
      const result = reviewGrad(raw, run!.plan).rows[0]
      setRight((v) => v + Number(result.correct))
      setFeedback(
        (result.kind === 'city' ? '城市要按一下。' : '山景要等一等，不按。') +
          (result.correct ? '这张做对了。' : '这张没有按规则完成。'),
      )
      setScreen('feedback')
    } else {
      pending.current = compact(raw)
      void save()
    }
    setRun(null)
  }
  if (initialIndex !== 0) return <p role="alert">连续画面无法从中间接续，请重新安排。</p>
  if (assetError)
    return (
      <div role="alert">
        原始图片未能完整载入。<button onClick={() => setReload((v) => v + 1)}>重试载入</button>
      </div>
    )
  const credit = (
    <small>
      照片由 Esterman 与 DeGutis 提供，按{' '}
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
        CC BY-SA 4.0
      </a>{' '}
      原样使用。
      <a
        href="https://github.com/manybrainsproject/TestMyBrainCodeRepo/tree/ec09ea0d35779bb39997131313dfd1380ee34922/TMB_Tests/TMB_GradCPT"
        target="_blank"
        rel="noreferrer"
      >
        查看原始任务及照片出处
      </a>
      。
    </small>
  )
  const limit =
    '图片以固定大小显示。坐在舒适的位置，保持页面在前台。换到其他页面或渐变长时间停住，正式任务会提前结束。'
  if (screen === 'intro')
    return (
      <CognitiveTaskIntro
        title="渐变持续操作"
        description={
          <>
            <p>照片会连续变化。看到城市就按一下，看到山景就不按。按后松开，再看下一张。</p>
            <p>
              {limit} 正式约{config.imageCount === 100 ? '80秒' : '4分钟'}，中途没有暂停。
            </p>
            {credit}
          </>
        }
        hint="先练8张。至少做对7张才进入正式，前4张慢一些。"
        example={
          <div className="grad-examples">
            {assets && (
              <>
                <figure>
                  <img src={assets.urls['city1.png']} alt="城市街景示例" />
                  <figcaption>城市 · 按一下</figcaption>
                </figure>
                <figure>
                  <img src={assets.urls['mountain1.png']} alt="山景示例" />
                  <figcaption>山景 · 不按</figcaption>
                </figure>
              </>
            )}
          </div>
        }
        disabled={!assets}
        onAction={() => {
          setRight(0)
          practice(0, round)
        }}
        actionLabel={assets ? '开始练习' : '正在校验原始照片'}
      />
    )
  return (
    <CognitiveTaskPanel ariaLabel="渐变持续操作">
      <div className="grad-task">
        {run && assets && (
          <Film
            key={run.id}
            run={run}
            assets={assets}
            config={config}
            keyboardOnly={taskContext.requiredInput === 'KEYBOARD'}
            onEnd={end}
          />
        )}
        {screen === 'feedback' && (
          <>
            <h2>练习 {n + 1} / 8</h2>
            <p>{feedback}</p>
            <button
              onClick={() => {
                if (n < 7) practice(n + 1, round)
                else setScreen(right >= 7 ? 'ready' : round < 2 ? 'repeat' : 'stopped')
              }}
            >
              {n < 7 ? '下一张练习' : '查看练习结果'}
            </button>
          </>
        )}
        {screen === 'practiceRetry' && (
          <>
            <p>{feedback}</p>
            <button onClick={() => practice(n, round)}>重做本张练习</button>
          </>
        )}
        {screen === 'repeat' && (
          <>
            <p>本轮做对 {right} 张。再看看两类照片，记住城市按、山景不按。</p>
            <button
              onClick={() => {
                setRound(round + 1)
                setN(0)
                setRight(0)
                setScreen('intro')
              }}
            >
              重新看规则
            </button>
          </>
        )}
        {screen === 'stopped' && (
          <p role="status">三轮练习已结束，未开始正式记录。请联系施测教师重新安排。</p>
        )}
        {screen === 'ready' && (
          <>
            <h2>准备正式看片</h2>
            <p>{limit} 城市按、山景不按。此后不提示对错。</p>
            <button
              onClick={() => {
                setRun({ id: 'formal', plan: formalPlan(config, taskContext.randomSeed) })
                setScreen('formal')
              }}
            >
              开始连续看片
            </button>
          </>
        )}
        {screen === 'saving' && <p role="status">正在保存呈现记录…</p>}
        {screen === 'retry' && (
          <>
            <p role="alert">已保留本次记录。</p>
            <button onClick={() => void save()}>重试保存</button>
          </>
        )}
        {screen === 'done' && (
          <p role="status">
            {pending.current?.status === 'interrupted'
              ? '正式呈现提前结束，已有记录已保存。'
              : '本次正式记录已保存。'}
          </p>
        )}
        {credit}
      </div>
    </CognitiveTaskPanel>
  )
}
export function GradTask(props: CognitiveTaskProps) {
  const { config, configVersion } = props.taskContext
  if (!matchesConfig(config) || configVersion !== '1.0.0' || !props.taskContext.randomSeed)
    return <p role="alert">渐变照片配置无效。</p>
  return <Session {...props} config={config} />
}
