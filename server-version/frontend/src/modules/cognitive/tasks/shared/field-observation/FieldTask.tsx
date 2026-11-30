import React, { useRef, useState } from 'react'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import { ObservedTask } from '../school-performance/ObservedTask'
import { instructions } from './instructions'
import {
  items,
  itemOrder,
  material,
  orientation,
  localDate,
  weekdays,
  validValue,
  type FieldKey,
  type Item,
} from './protocol'

interface Setup {
  tasteLot: string | null
  forceMilliNewton: number | null
  kit: string
  hand: '左' | '右' | '未确定'
  purpose: '个别发展评估' | '现场表现测量'
  primary: string
  secondary: string | null
  zone: string
  observedAt: string
  verified: true
}
interface Entry {
  id: string
  status: 'observed' | 'unavailable'
  values: string[]
}
interface Row {
  item: number
  status: 'observed' | 'interrupted'
  setup: Setup
  entries: Entry[]
  stopReason?: 'student' | 'equipment' | 'examiner'
}
const code = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,47}$/
function SetupForm({ kind, onReady }: { kind: FieldKey; onReady: (s: Setup) => void }) {
  const [kit, setKit] = useState(''),
    [primary, setPrimary] = useState(''),
    [tasteLot, setTasteLot] = useState(''),
    [force, setForce] = useState(''),
    [secondary, setSecondary] = useState(''),
    [hand, setHand] = useState(''),
    [check, setCheck] = useState(false),
    [purpose, setPurpose] = useState(false)
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone),
    [error, setError] = useState('')
  const needsHand = ['gratingorientation', 'endstategrip', 'nineholepeg'].includes(kind)
  function start() {
    if (
      !code.test(kit) ||
      !code.test(primary) ||
      (kind === 'smelltasteid' && !code.test(tasteLot)) ||
      (kind === 'gratingorientation' &&
        (!/^\d+$/.test(force) || Number(force) <= 0 || Number(force) > 10000)) ||
      (kind === 'gestureimitation' && (!code.test(secondary) || primary === secondary)) ||
      !check ||
      (orientation(kind) && !purpose) ||
      (needsHand && !hand)
    ) {
      setError('请完成施测条件核实，观察者代码须可区分。')
      return
    }
    if ((kind === 'gratingorientation' || kind === 'endstategrip') && hand === '未确定') {
      setError('请确认实际使用的手。')
      return
    }
    const observedAt = new Date().toISOString()
    try {
      localDate(observedAt, zone)
    } catch {
      setError('请核实施测地的有效时区，如 Asia/Shanghai。')
      return
    }
    onReady({
      kit,
      tasteLot: kind === 'smelltasteid' ? tasteLot : null,
      forceMilliNewton: kind === 'gratingorientation' ? Number(force) : null,
      primary,
      secondary: kind === 'gestureimitation' ? secondary : null,
      hand: (hand || '未确定') as Setup['hand'],
      purpose: orientation(kind) ? '个别发展评估' : '现场表现测量',
      verified: true,
      observedAt,
      zone,
    })
  }
  return (
    <section className="school-performance">
      <h2>现场施测条件</h2>
      <p>{instructions[kind].instructions}</p>
      <p>主试使用本屏幕记录。代码限字母、数字、点、横线、下划线或斜线。仅填写器材或去标识代码。</p>
      <label>
        {orientation(kind) ? '现场参照单版本代码' : '器材型号及版本或批次代码'}
        <input value={kit} onChange={(e) => setKit(e.target.value)} maxLength={48} />
      </label>
      {kind === 'smelltasteid' && (
        <label>
          味条批次代码
          <input value={tasteLot} onChange={(e) => setTasteLot(e.target.value)} maxLength={48} />
        </label>
      )}
      {kind === 'gratingorientation' && (
        <label>
          器材标定接触力（毫牛顿）
          <input type="number" min="1" step="1" value={force} onChange={(e) => setForce(e.target.value)} />
        </label>
      )}
      <label>
        主试代码
        <input value={primary} onChange={(e) => setPrimary(e.target.value)} maxLength={48} />
      </label>
      {kind === 'gestureimitation' && (
        <label>
          独立观察者乙代码
          <input value={secondary} onChange={(e) => setSecondary(e.target.value)} maxLength={48} />
        </label>
      )}
      {needsHand && (
        <label>
          {kind === 'nineholepeg' ? '优势手' : '本次施测手'}
          <select value={hand} onChange={(e) => setHand(e.target.value)}>
            <option value="">请选择</option>
            {['左', '右', ...(kind === 'nineholepeg' ? ['未确定'] : [])].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      {orientation(kind) && (
        <>
          <label>
            施测地时区
            <input value={zone} onChange={(e) => setZone(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={purpose} onChange={(e) => setPurpose(e.target.checked)} />
            本次已获安排用于这名学生的个别发展评估，已核实现场参照及可接受答案。
          </label>
        </>
      )}
      <label>
        <input type="checkbox" checked={check} onChange={(e) => setCheck(e.target.checked)} />
        {kind === 'smelltasteid'
          ? '已核对适龄材料、禁忌、效期、选项熟悉度及单人使用条件。'
          : '已核实器材或参照、统一呈现方式及受试者适用条件。'}
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={start}>
        确认并开始演练
      </button>
    </section>
  )
}
function ObservationRound({
  kind,
  block,
  seed,
  setup,
  practice,
  done,
}: {
  kind: FieldKey
  block: number
  seed: string
  setup: Setup
  practice: boolean
  done: (row: Row, pass: boolean) => void
}) {
  const stamp = useRef(new Date().toISOString()),
    [rows, save] = useState<Entry[]>([]),
    [values, setValues] = useState<string[]>([]),
    [second, setSecond] = useState(false),
    [warning, warn] = useState(''),
    [stopReason, setStopReason] = useState<NonNullable<Row['stopReason']> | ''>('')
  const plan = items(kind, seed, block, setup.hand),
    item = plan[rows.length],
    ref = practice ? '2026-04-06' : localDate(stamp.current, setup.zone)
  function finish(entries: Entry[], interrupted: boolean) {
    done(
      {
        item: block,
        entries,
        ...(interrupted && stopReason ? { stopReason } : {}),
        status: interrupted ? 'interrupted' : 'observed',
        setup: { ...setup, observedAt: stamp.current },
      },
      !interrupted &&
        entries.every(
          (r, i) =>
            r.status === 'observed' &&
            (!practice ||
              !['gratingorientation', 'smelltasteid'].includes(kind) ||
              r.values[0] === plan[i].answer),
        ),
    )
  }
  function record(unavailable = false) {
    const clean = item.fields.map((_, i) => values[i] ?? '')
    if (!unavailable && !item.fields.every((f, i) => validValue(f, clean[i]))) {
      warn('请逐项填写实际观察；未能施测可单独标记。')
      return
    }
    if (!unavailable && kind === 'timeorientation') {
      const correct = item.id === 'date' ? ref : weekdays[new Date(ref + 'T00:00:00Z').getUTCDay()]
      if ((clean[0] === correct) !== (clean[1] === '独立正确')) {
        warn('首次回答与所选提示等级不符，请核对现场参照。')
        return
      }
    }
    const next: Entry[] = [
      ...rows,
      { id: item.id, status: unavailable ? 'unavailable' : 'observed', values: unavailable ? [] : clean },
    ]
    if (next.length === plan.length) finish(next, false)
    else {
      save(next)
      setValues([])
      setSecond(false)
      warn('')
    }
  }
  function field(f: Item['fields'][number], i: number) {
    const change = (v: string) => {
      setValues((old) => {
        const next = old.slice()
        next[i] = v
        return next
      })
      warn('')
    }
    if (f.date)
      return (
        <div key={item.id + '/' + i}>
          <label>
            {f.label}
            <input
              aria-label={f.label} type="date"
              value={values[i] === '不知道' ? '' : (values[i] ?? '')}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <button type="button" aria-pressed={values[i] === '不知道'} onClick={() => change('不知道')}>
            学生回答不知道
          </button>
        </div>
      )
    return (
      <label key={item.id + '/' + i}>
        {f.label}
        {f.choices ? (
          <select aria-label={f.label} value={values[i] ?? ''} onChange={(e) => change(e.target.value)}>
            <option value="">请选择观察结果</option>
            {f.choices.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : (
          <input
            aria-label={f.label} type="number"
            step="1"
            min={f.range?.[0]}
            max={f.range?.[1]}
            value={values[i] ?? ''}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </label>
    )
  }
  return (
    <section className="school-performance">
      <h2>
        {practice ? '独立练习' : '现场观察'} · {rows.length + 1} / {plan.length}
      </h2>
      <p>{item.prompt}</p>
      {kind === 'timeorientation' && (
        <p>
          主试参照{practice ? '（虚构日期）' : ''}：{ref}，{weekdays[new Date(ref + 'T00:00:00Z').getUTCDay()]}
          。
        </p>
      )}
      {kind === 'gestureimitation' && (
        <p>两人先独立在纸上编码。当前登记观察者{second ? '乙' : '甲'}的原始评分。</p>
      )}
      {item.fields.map((v, i) => (kind === 'gestureimitation' && i >= 3 !== second ? null : field(v, i)))}
      {warning && <p role="alert">{warning}</p>}
      {kind === 'gestureimitation' && !second ? (
        <button
          type="button"
          onClick={() => {
            if (item.fields.slice(0, 3).every((v, i) => validValue(v, values[i] ?? ''))) {
              setSecond(true)
              warn('')
            } else warn('先完整登记观察者甲的三项评分。')
          }}
        >
          锁定甲的评分并登记乙
        </button>
      ) : (
        <button type="button" onClick={() => record()}>
          确认本项观察
        </button>
      )}
      {!practice && (
        <button type="button" onClick={() => record(true)}>
          本项无法观察
        </button>
      )}
      {!practice && <label>
        中止原因
        <select value={stopReason} onChange={event => setStopReason(event.target.value as typeof stopReason)}>
          <option value="">如需中止，请选择</option>
          <option value="student">学生要求停止或无法继续</option>
          <option value="equipment">器材或环境中断</option>
          <option value="examiner">主试决定停止</option>
        </select>
      </label>}
      <button type="button" disabled={!practice && !stopReason} onClick={() => finish(rows, true)}>
        中止本份施测
      </button>
    </section>
  )
}
export function FieldTask(p: CognitiveTaskProps & { kind: FieldKey }) {
  const [setup, setSetup] = useState<Setup | null>(null),
    k = p.kind,
    text = instructions[k]
  return (
    <ObservedTask<Row>
      {...p}
      kind={k}
      material={material(k)}
      title={text.title}
      intro={text.intro}
      example={text.example}
      practiceTip={text.instructions}
      itemOrder={(seed) => itemOrder(k, seed)}
      renderRound={(block, practice, done) =>
        setup ? (
          <ObservationRound
            kind={k}
            block={block}
            seed={p.taskContext.randomSeed}
            setup={setup}
            practice={practice}
            done={done}
          />
        ) : (
          <SetupForm kind={k} onReady={setSetup} />
        )
      }
    />
  )
}
