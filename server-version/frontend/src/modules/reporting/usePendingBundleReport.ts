import {useEffect, useRef, useState} from 'react'

export function usePendingBundleReport(key: string | undefined, reload: () => void | Promise<void>) {
  const [expired, setExpired] = useState<string>()
  const [restartCount, setRestartCount] = useState(0)
  const reloadRef = useRef(reload)
  useEffect(() => { reloadRef.current = reload }, [reload])
  useEffect(() => {
    if (!key) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const deadline = setTimeout(() => {
      cancelled = true
      clearTimeout(timer)
      setExpired(key)
    }, 30_000)
    const schedule = (delay: number) => {
      timer = setTimeout(async () => {
        try { await reloadRef.current() } catch { /* A transient read can recover on the next poll. */ }
        if (!cancelled) schedule(Math.min(5_000, delay * 2))
      }, delay)
    }
    schedule(800)
    return () => { cancelled = true; clearTimeout(timer); clearTimeout(deadline) }
  }, [key, restartCount])
  return { expired: Boolean(key && expired === key), restart: () => {
    setExpired(undefined)
    setRestartCount(value => value + 1)
  } }
}
