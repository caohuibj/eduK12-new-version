import { useEffect, useRef } from 'react'
export function useInterruption(active: boolean, onLost: () => void) {
  const latest = useRef(onLost)
  latest.current = onLost
  useEffect(() => {
    if (!active) return
    const blur = () => latest.current(),
      visible = () => {
        if (document.hidden) blur()
      }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [active])
}
