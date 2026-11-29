import { useId } from 'react'
import { contours, maskOffsets } from './artwork'

// The same spatial mask grows at each level; newly visible ink never erases old ink.
export function Stimulus({ id, level }: { id: string; level: number }) {
  const clipId = useId().replace(/:/g, '') + '-windows'
  const offset = maskOffsets[id]
  return (
    <svg
      role="img"
      aria-label={level === 4 ? '完整的物体线图' : '不完整的物体线图，第' + level + '级'}
      className="fragment-picture"
      viewBox="0 0 120 120"
    >
      {level < 4 && (
        <defs>
          <clipPath id={clipId}>
            {Array.from({ length: 64 }, (_, i) => {
              const x = i % 8,
                y = Math.floor(i / 8)
              return (3 * x + 5 * y + offset) % 8 < level * 2 ? (
                <rect key={i} x={x * 15} y={y * 15} width={15} height={15} />
              ) : null
            })}
          </clipPath>
        </defs>
      )}
      <g
        clipPath={level < 4 ? 'url(#' + clipId + ')' : undefined}
        fill="none"
        stroke="#23394a"
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {contours[id].map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    </svg>
  )
}
