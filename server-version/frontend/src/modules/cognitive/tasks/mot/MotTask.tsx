import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import {
  CognitiveTaskExample,
  CognitiveTaskIntro,
  CognitiveTaskPanel,
} from '../shared/CognitiveTaskPresentation'
import {
  encodeFrames,
  timingFault,
  fieldSize,
  matchesConfig,
  planFor,
  position,
  type Calibration,
  type Config,
  type Trial,
} from './protocol'
import './mot.css'
const clock = () => Math.round(performance.now() * 1000) / 1000
function display() {
  return {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio || 1,
    zoom: window.visualViewport?.scale ?? 1,
  }
}
function CalibrationView({ onConfirm }: { onConfirm: (c: Calibration) => void }) {
  const [pixels, setPixels] = useState(160),
    [distance, setDistance] = useState(''),
    [checked, setChecked] = useState(false)
  const c = { referenceCssPx: pixels, viewingDistanceMm: Number(distance) * 10, ...display() },
    valid = Number.isFinite(c.viewingDistanceMm) && c.viewingDistanceMm >= 100 && c.viewingDistanceMm <= 2000
  const field = useRef<HTMLDivElement>(null),
    fits =
      valid &&
      fieldSize(c) + 4 <=
        Math.min(field.current?.clientWidth ?? window.innerWidth - 48, window.innerHeight - 80)
  return (
    <div ref={field}>
      <h2>设置屏幕和观看距离</h2>
      <p>请老师或同伴用直尺帮忙。调节滑块，让下面两个端点相距5厘米。</p>
      <div className="mot-ruler" aria-label="五厘米标尺" style={{ width: pixels }} />
      <label>
        调整标尺长度
        <input
          type="range"
          min="50"
          max="430"
          value={pixels}
          onChange={(e) => {
            setPixels(+e.target.value)
            setChecked(false)
          }}
        />
      </label>
      <label>
        眼睛到屏幕的距离（厘米）
        <input
          type="number"
          min="10"
          max="200"
          value={distance}
          onChange={(e) => {
            setDistance(e.target.value)
            setChecked(false)
          }}
        />
      </label>
      <label>
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        已经用尺测量，并会保持这个距离
      </label>
      {valid && !fits && (
        <p role="alert">当前屏幕放不下按实测距离计算的追踪区域。请调整观看距离并重新测量，或使用较大屏幕。</p>
      )}
      <button type="button" disabled={!valid || !fits || !checked} onClick={() => onConfirm(c)}>
        确认校准
      </button>
    </div>
  )
}
function Tracking({
  plan,
  config,
  cal,
  index,
  keyboardOnly,
  onEnd,
}: {
  plan: ReturnType<typeof planFor>
  config: Config
  cal: Calibration
  index: number
  keyboardOnly: boolean
  onEnd: (t: Trial) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    raw = useRef<Trial | null>(null),
    finished = useRef(false),
    notify = useRef(onEnd)
  notify.current = onEnd
  const [phase, setPhase] = useState<'cue' | 'motion' | 'mask' | 'probe'>('cue'),
    [selected, setSelected] = useState<number[]>([])
  const side = fieldSize(cal),
    dpr = cal.devicePixelRatio
  const complete = (stop: Trial['stop']) => {
    if (finished.current || !raw.current) return
    finished.current = true
    raw.current.end = clock()
    raw.current.stop = stop
    notify.current(structuredClone(raw.current))
  }
  useLayoutEffect(() => {
    let raf = 0,
      current: 'cue' | 'motion' | 'mask' | 'probe' = 'cue'
    const ctx = canvas.current!.getContext('2d')!
    finished.current = false
    raw.current = null
    function render(ms: number, targets: boolean) {
      ctx.setTransform(canvas.current!.width / 12, 0, 0, canvas.current!.height / 12, 0, 0)
      ctx.fillStyle = '#ededed'
      ctx.fillRect(0, 0, 12, 12)
      for (const [i, o] of plan.objects.entries()) {
        const p = position(o, ms)
        ctx.beginPath()
        ctx.fillStyle = '#202124'
        ctx.arc(p.x, p.y, 0.6, 0, 2 * Math.PI)
        ctx.fill()
        if (targets && plan.targetIds.includes(i)) {
          ctx.strokeStyle = '#e43e25'
          ctx.lineWidth = 0.24
          ctx.beginPath()
          ctx.arc(p.x, p.y, 0.48, 0, 2 * Math.PI)
          ctx.stroke()
          ctx.fillStyle = 'white'
          ctx.beginPath()
          ctx.arc(p.x, p.y, 0.13, 0, 2 * Math.PI)
          ctx.fill()
        }
      }
    }
    function tick() {
      if (finished.current) return
      const now = clock()
      if (!raw.current) {
        raw.current = {
          phase: 'test',
          index,
          load: plan.load,
          calibration: cal,
          cueOn: now,
          motionOn: null,
          hideOn: null,
          probeOn: null,
          end: now,
          frameOffsetsMs: [],
          selected: [],
          stop: 'complete',
        }
        render(0, true)
      }
      const t = raw.current
      if (current === 'cue' && now - t.cueOn >= config.cueMs) {
        current = 'motion'
        setPhase('motion')
        t.motionOn = now
      }
      if (current === 'motion') {
        const elapsed = now - t.motionOn!
        if (elapsed >= config.motionMs) {
          current = 'mask'
          setPhase('mask')
          t.hideOn = now
          ctx.fillStyle = '#e3e6e8'
          ctx.fillRect(0, 0, 12, 12)
          ctx.fillStyle = '#aab2b6'
          for (let i = 0; i < 24; i++)
            for (let j = i % 2; j < 24; j += 2) ctx.fillRect(i / 2, j / 2, 0.5, 0.5)
        } else {
          if (t.frameOffsetsMs.length >= 4096) {
            complete('frame_capacity')
            return
          }
          t.frameOffsetsMs.push(elapsed)
          render(elapsed, false)
        }
      }
      if (current === 'mask' && now - t.hideOn! >= config.maskMs) {
        current = 'probe'
        setPhase('probe')
        return
      }
      raf = requestAnimationFrame(tick)
    }
    const blur = () => complete('window_blur'),
      hidden = () => {
        if (document.hidden) complete('visibility_lost')
      },
      resize = () => {
        const d = display()
        if (
          d.viewportWidth !== cal.viewportWidth ||
          d.viewportHeight !== cal.viewportHeight ||
          d.devicePixelRatio !== cal.devicePixelRatio ||
          d.zoom !== cal.zoom
        )
          complete('layout_changed')
      }
    // Commit the cue immediately so a subsequent blur still has an auditable onset.
    tick()
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('resize', resize)
    window.visualViewport?.addEventListener('resize', resize)
    resize()
    hidden()
    return () => {
      finished.current = true
      cancelAnimationFrame(raf)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('resize', resize)
      window.visualViewport?.removeEventListener('resize', resize)
    }
  }, [cal, config, index, plan])
  useLayoutEffect(() => {
    if (phase === 'probe' && raw.current && !finished.current) raw.current.probeOn = clock()
  }, [phase])
  function toggle(id: number) {
    if (phase !== 'probe' || finished.current || !raw.current) return
    const values = raw.current.selected,
      next = values.includes(id)
        ? values.filter((v) => v !== id)
        : values.length < plan.load
          ? [...values, id]
          : values
    raw.current.selected = next
    setSelected(next)
  }
  return (
    <section className="mot-round">
      <h2>
        {phase === 'cue'
          ? '记住带圈的球'
          : phase === 'motion'
            ? '继续追踪'
            : phase === 'mask'
              ? '等小球再出现'
              : '选出刚才追踪的小球'}
      </h2>
      <p>
        本轮追踪 {plan.load} 个。
        {phase === 'probe' ? '已选 ' + selected.length + ' 个，可再次点选取消。' : ''}
      </p>
      <div className="mot-field" style={{ width: side, height: side }}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={phase === 'cue' ? '提示目标小球' : phase === 'motion' ? '无标记的移动小球' : '画面遮盖'}
          hidden={phase === 'probe'}
          width={Math.round(side * dpr)}
          height={Math.round(side * dpr)}
        />
        {phase === 'probe' &&
          plan.objects.map((o, i) => {
            const p = position(o, config.motionMs)
            return (
              <button
                key={i}
                type="button"
                className="mot-probe"
                aria-label={'球 ' + (plan.labels[i] + 1)}
                aria-pressed={selected.includes(i)}
                onClick={(e) => {
                  if (!keyboardOnly || e.detail === 0) toggle(i)
                }}
                style={{ left: (p.x / 12) * 100 + '%', top: (p.y / 12) * 100 + '%' }}
              >
                {plan.labels[i] + 1}
              </button>
            )
          })}
      </div>
      {phase === 'probe' && (
        <button
          type="button"
          disabled={selected.length !== plan.load}
          onClick={(e) => {
            if (!keyboardOnly || e.detail === 0) complete('complete')
          }}
        >
          确认所选小球
        </button>
      )}
    </section>
  )
}
function Session({
  config,
  taskContext,
  onTrialComplete,
  onTaskComplete,
  trialIndex,
}: CognitiveTaskProps & { config: Config }) {
  const [initial] = useState(trialIndex),
    [screen, setScreen] = useState('intro'),
    [cal, setCal] = useState<Calibration | null>(null),
    [practice, setPractice] = useState(true),
    [index, setIndex] = useState(0),
    [feedback, setFeedback] = useState(''),
    [plan, setPlan] = useState<ReturnType<typeof planFor> | null>(null)
  const pending = useRef<Trial | null>(null),
    accepted = useRef(false),
    busy = useRef(false),
    mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  function run() {
    setPlan(planFor(config, taskContext.randomSeed, index, practice))
    setScreen('track')
  }
  async function save() {
    const t = pending.current
    if (!t || busy.current) return
    busy.current = true
    setScreen('saving')
    try {
      if (!accepted.current) {
        if ((await onTrialComplete(encodeFrames(t))) === false) throw Error('保存未确认')
        accepted.current = true
      }
      const last = t.stop !== 'complete' || index + 1 === config.totalTrials
      if (last) await onTaskComplete?.()
      if (mounted.current) {
        if (last) setScreen('done')
        else {
          setIndex(index + 1)
          setScreen('ready')
        }
      }
      accepted.current = false
      pending.current = null
    } catch {
      if (mounted.current) setScreen('retry')
    } finally {
      busy.current = false
    }
  }
  function end(t: Trial) {
    if (practice) {
      if (t.stop !== 'complete') {
        setFeedback('练习中断。请重新校准后再追踪。')
        setScreen('calibrate')
        return
      }
      if (timingFault(t, config)) {
        setScreen('practiceTiming')
        return
      }
      const n = t.selected.filter((id) => plan!.targetIds.includes(id)).length
      setFeedback('本轮追踪 ' + plan!.load + ' 个，你选中了 ' + n + ' 个原目标。')
      setScreen('feedback')
    } else {
      pending.current = t
      void save()
    }
  }
  if (initial !== 0) return <p role="alert">已呈现的运动无法重建，请重新安排本次追踪。</p>
  if (screen === 'intro')
    return (
      <CognitiveTaskIntro
        title="多目标追踪"
        description={
          <>
            <p>
              先记住带圈的小球。圈会消失，小球一起移动；用眼睛跟住刚才带圈的球。画面遮住后再出现时，选出原来的球。
            </p>
            <p>本轮可能追踪2、3或5个。最后的数字只用来方便选择。运动中保持屏幕和观看距离不变。</p>
          </>
        }
        example={
          <CognitiveTaskExample
            steps={[
              { label: '记住目标', value: '◉ ● ◉' },
              { label: '跟着移动', value: '● ● ●' },
              { label: '遮盖后选球', value: '选原来带圈的' },
            ]}
            result="先记住哪几个球带圈，移动时跟住它们，最后再选择。"
          />
        }
        hint="先用直尺校准，再练两轮。正式有多轮，可以在轮与轮之间休息。正式追踪时切换页面，整场会提前结束。当前轮不计分，之前完整有效的轮次保留。"
        actionLabel="设置观看距离"
        onAction={() => setScreen('calibrate')}
      />
    )
  return (
    <CognitiveTaskPanel ariaLabel="多目标追踪">
      <div className="mot-task">
        {screen === 'calibrate' && (
          <CalibrationView
            onConfirm={(v) => {
              setCal(v)
              setScreen('ready')
            }}
          />
        )}
        {screen === 'ready' && (
          <>
            <h2>
              {practice ? '练习' : '正式'} {index + 1} / {practice ? 2 : config.totalTrials}
            </h2>
            <p>准备好再出示，记住带圈的小球；追踪中途没有暂停。</p>
            {!practice && index === 0 && (
              <button
                onClick={() => {
                  setPractice(true)
                  setIndex(0)
                }}
              >
                再练两轮
              </button>
            )}
            <button onClick={run}>开始本轮追踪</button>
          </>
        )}
        {screen === 'track' && plan && cal && (
          <Tracking
            key={String(practice) + ':' + index}
            plan={plan}
            config={config}
            index={index}
            cal={cal}
            keyboardOnly={taskContext.requiredInput === 'KEYBOARD'}
            onEnd={end}
          />
        )}
        {screen === 'practiceTiming' && (
          <>
            <p role="alert">这一轮画面有停顿，暂时无法判断追踪情况。</p>
            <button onClick={() => setScreen('ready')}>重做本轮练习</button>
          </>
        )}
        {screen === 'feedback' && (
          <>
            <p>{feedback}</p>
            <button
              onClick={() => {
                if (index === 1) {
                  setPractice(false)
                  setIndex(0)
                } else setIndex(index + 1)
                setScreen('ready')
              }}
            >
              {index === 1 ? '准备正式追踪' : '下一轮练习'}
            </button>
          </>
        )}
        {screen === 'saving' && <p role="status">正在保存追踪记录…</p>}
        {screen === 'retry' && (
          <>
            <p role="alert">已保留本轮记录。</p>
            <button onClick={() => void save()}>重试保存</button>
          </>
        )}
        {screen === 'done' && <p role="status">本次追踪记录已保存。</p>}
      </div>
    </CognitiveTaskPanel>
  )
}
export function MotTask(props: CognitiveTaskProps) {
  const { config, configVersion } = props.taskContext
  if (!matchesConfig(config) || configVersion !== '2.0.0' || !props.taskContext.randomSeed)
    return <p role="alert">追踪配置无效。</p>
  return <Session {...props} config={config} />
}
