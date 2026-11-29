import { ink } from './ink'
export function Picture({ object, whole = false }: { object: string; whole?: boolean }) {
  return (
    <svg
      className="priming-picture"
      role="img"
      aria-label={whole ? '完整物品线图' : '不完整物品线图'}
      viewBox="0 0 120 100"
    >
      <rect width="120" height="100" fill="white" />
      <g fill="none" stroke="#213747" strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="butt">
        {ink[object].map((d, i) => (
          <path
            key={i}
            d={d}
            pathLength={100}
            strokeDasharray={whole ? undefined : '11 14'}
            strokeDashoffset={whole ? undefined : (i * 7) % 25}
          />
        ))}
      </g>
    </svg>
  )
}
