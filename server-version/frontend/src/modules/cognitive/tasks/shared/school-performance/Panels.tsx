import React from 'react'
const ink = '#374753',
  blue = '#4f83a5',
  green = '#719467'
function Person({ x, y, reach = false }: { x: number; y: number; reach?: boolean }) {
  return (
    <g
      transform={'translate(' + x + ' ' + y + ')'}
      stroke={ink}
      strokeWidth={2.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="0" cy="-25" r="7" fill="#dfb38a" />
      <path d="M-5 -18 L4 -18 L8 1 L-7 1 Z" fill={blue} />
      <path
        d={reach ? 'M3 -14 L12 -6 L22 -8 M-4 -14 L6 -4 L17 -5' : 'M3 -14 L9 -3 M-4 -14 L-10 -3'}
        fill="none"
      />
      <path d="M-3 1 L-5 17 L-10 17 M4 1 L7 16 L12 17" fill="none" />
    </g>
  )
}
function Book({ x, y, color = blue, angle = 0 }: { x: number; y: number; color?: string; angle?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <rect width="29" height="6" rx="1" fill={color} stroke={ink} />
      <path d="M3 3 H26" stroke="#fff" />
    </g>
  )
}
function Wavy({ x, y }: { x: number; y: number }) {
  return (
    <path
      transform={`translate(${x} ${y})`}
      d="M0 0 Q8 -5 16 0 T32 0 M6 7 Q12 5 18 7"
      fill="none"
      stroke="#7295a5"
      strokeWidth="2"
    />
  )
}
function Scene({ kind, s }: { kind: string; s: number }) {
  const actor = <Person x={s === 3 ? 115 : 43} y={75} reach={s === 2} />
  if (kind === 'paperboat')
    return (
      <>
        <path d="M0 76 Q55 61 160 72 V112 H0Z" fill="#b8dbe4" />
        <Wavy x={25} y={91} />
        {actor}
        <path
          d={s < 3 ? 'M89 83 L94 69 L105 71 L110 83Z' : 'M99 90 L102 78 L113 81 L117 91Z'}
          fill="#939796"
          stroke={ink}
        />
        <g transform={'translate(' + (s === 3 ? 129 : s === 0 ? 56 : 75) + ' 79)'}>
          <path d="M-15 -2 L14 -2 L5 5 L-7 5 Z M-9 -2 L1 -12 L8 -2" fill="#fff" stroke={ink} />
        </g>
        {s === 2 && <path d="M62 67 L99 79" stroke="#926943" strokeWidth="4" />}
      </>
    )
  if (kind === 'hanging')
    return (
      <>
        {actor}
        <path d="M64 102 V34 M145 102 V29 M64 39 Q104 44 145 34" fill="none" stroke="#735f4b" strokeWidth="3" />
        <g
          transform={
            s === 1 ? 'translate(86 80) rotate(12)' : s === 2 ? 'translate(63 61)' : 'translate(100 37)'
          }
        >
          <rect width="23" height="28" fill="#fff8d2" stroke={ink} />
          <circle cx="13" cy="8" r="4" fill="#e9b159" />
          <path d="M3 22 L10 13 L20 24" fill={green} />
        </g>
        {s >= 2 && (
          <g fill="#ae6747">
            <rect x={s === 2 ? 65 : 102} y={s === 2 ? 58 : 34} width="3" height="10" />
            <rect x={s === 2 ? 72 : 117} y={s === 2 ? 56 : 33} width="3" height="10" />
          </g>
        )}
        {(s === 1 || s === 3) && <Wavy x={12} y={25} />}
      </>
    )
  if (kind === 'ball')
    return (
      <>
        {actor}
        <g fill="#9b7655" stroke={ink}>
          <rect x="76" y="63" width="67" height="7" />
          <rect x="81" y="71" width="5" height="23" />
          <rect x="133" y="70" width="5" height="24" />
        </g>
        <circle cx={[61, 107, 94, 59][s]} cy="89" r="8" fill="#d58857" stroke={ink} />
        {s === 2 && <path d="M56 70 L96 88" stroke="#75543c" strokeWidth="4" />}
      </>
    )
  if (kind === 'flower')
    return (
      <>
        {actor}
        <path d="M86 66 H121 L117 90 H92Z" fill="#b87958" stroke={ink} />
        <path
          d="M103 66 V45 M103 57 Q84 56 88 46 Q100 46 103 57 M104 51 Q116 38 122 43 Q118 53 104 52"
          fill={green}
          stroke={green}
          strokeWidth="2"
        />
        {s < 2 && (
          <>
            <g transform="rotate(25 78 51)" fill={blue} stroke={ink}>
              <rect x="65" y="43" width="16" height="13" />
              <path d="M80 46 L92 39 L87 49Z" />
            </g>
            <path d="M92 47 Q100 48 102 61" stroke="#629cc5" strokeWidth="2" fill="none" />
          </>
        )}
        {s === 1 && <path d="M118 78 Q132 79 136 92" fill="none" stroke="#68add0" strokeWidth="3" />}
        {s >= 2 && <circle cx={s === 2 ? 65 : 117} cy={s === 2 ? 68 : 79} r="4" fill="#866949" stroke={ink} />}
      </>
    )
  if (kind === 'books')
    return (
      <>
        {actor}
        <rect x="72" y="72" width="77" height="5" fill="#927457" />
        <path d="M76 77 V98 M142 77 V98" stroke={ink} strokeWidth="3" />
        <Book x={101} y={66} />
        <Book x={s === 1 ? 57 : 101} y={s === 1 ? 95 : 60} color={green} angle={s === 0 ? -10 : 0} />
        <Book x={[94, 86, 61, 101][s]} y={[56, 97, 63, 54][s]} color="#bb7354" angle={[18, 8, -20, 0][s]} />
      </>
    )
  if (kind === 'apples')
    return (
      <>
        {actor}
        <g transform={`translate(${s === 0 ? 54 : s === 3 ? 101 : 64} ${s === 0 ? 72 : s === 3 ? 84 : 94})`}>
          <path d="M0 -13 H26 L21 0 H4Z" fill="#ab855a" stroke={ink} />
          <path
            d={s === 1 || s === 2 ? 'M3 -13 Q0 -24 -5 -26' : 'M3 -13 Q13 -34 23 -13'}
            fill="none"
            stroke={ink}
            strokeWidth="2"
          />
          {(s === 0 || s === 3) &&
            [8, 16, 22].map((x) => <circle key={x} cx={x} cy="-14" r="4.5" fill="#be674f" />)}
        </g>
        {s === 1 || s === 2
          ? [82, 97, 116].map((x, i) => (
              <circle
                key={x}
                cx={s === 2 && i === 0 ? 63 : x}
                cy={s === 2 && i === 0 ? 69 : 90 + (i % 2) * 6}
                r="5.5"
                fill="#be674f"
                stroke={ink}
              />
            ))
          : null}
      </>
    )
  if (kind === 'puddle')
    return (
      <>
        <ellipse cx="93" cy="86" rx="54" ry="13" fill="#afcfd8" />
        {s >= 2 &&
          [64, 87, 111, 131]
            .slice(0, s === 2 ? 3 : 4)
            .map((x) => <ellipse key={x} cx={x} cy="84" rx="8" ry="4" fill="#8f8b7d" stroke={ink} />)}
        <Person x={[21, 32, 38, 132][s]} y={s === 3 ? 65 : 75} reach={s === 2} />
        {s === 1 && (
          <g fill="#918d7e">
            <ellipse cx="55" cy="102" rx="8" ry="4" />
            <ellipse cx="73" cy="99" rx="9" ry="4" />
          </g>
        )}
      </>
    )
  return (
    <>
      <path d="M0 88 Q87 65 160 83" fill="none" stroke="#947655" strokeWidth="10" />
      <path
        d={s < 2 ? 'M0 83 Q80 59 160 78' : 'M0 83 Q20 73 42 73 M123 72 Q145 71 160 77'}
        fill="none"
        stroke="#fff"
        strokeWidth="9"
      />
      <path d="M6 85 V55 M150 78 V50 M6 58 Q73 40 150 52" fill="none" stroke="#967a5b" strokeWidth="3" />
      <Person x={[32, 39, 57, 121][s]} y={s === 3 ? 53 : 63} reach={s === 2} />
      {s === 1 || s === 2 ? (
        <g stroke="#806444" strokeWidth="3">
          <path d="M61 39 L83 72" />
          <path d="M79 70 L73 79 L89 75Z" fill="#cfad6b" />
        </g>
      ) : null}
    </>
  )
}
const panelKeys = {
  picturenarration: ['paperboat', 'hanging', 'ball', 'flower'],
  picturewriting: ['books', 'apples', 'puddle', 'snow'],
}
export function Panels({ type, index }: { type: keyof typeof panelKeys; index: number }) {
  return (
    <div className="school-story-panels">
      {[0, 1, 2, 3].map((s) => (
        <figure key={s}>
          <svg viewBox="0 0 160 112" role="img" aria-label={'第' + (s + 1) + '幅情节图'}>
            <rect width="160" height="112" fill="#f5f1e6" />
            <path d="M0 96 H160" stroke="#c1b7a4" />
            <Scene kind={panelKeys[type][index]} s={s} />
          </svg>
          <figcaption>{s + 1}</figcaption>
        </figure>
      ))}
    </div>
  )
}
