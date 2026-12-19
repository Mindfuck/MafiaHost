import { useEffect } from 'react'

// A temporary loss spike should not toggle quality on every stats sample.
export class LinkBudget {
  level = 0
  private stable = 0
  sample(bad: boolean, severe = false) {
    if (bad || severe) {
      this.level = severe ? 2 : Math.min(2, this.level + 1)
      this.stable = 0
    } else if (++this.stable >= 3) {
      this.level = Math.max(0, this.level - 1)
      this.stable = 0
    }
    return this.level
  }
}

export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let dead = false,
      busy = false,
      lock: WakeLockSentinel | undefined
    async function acquire() {
      if (dead || busy || document.hidden || (lock && !lock.released)) return
      busy = true
      try {
        lock = await navigator.wakeLock.request('screen')
        if (dead || document.hidden) await lock.release()
      } catch {
        // Power saving or browser permissions can prevent a screen lock.
      } finally {
        busy = false
      }
    }
    void acquire()
    window.addEventListener('pointerdown', acquire)
    document.addEventListener('visibilitychange', acquire)
    window.addEventListener('pageshow', acquire)
    return () => {
      dead = true
      window.removeEventListener('pointerdown', acquire)
      document.removeEventListener('visibilitychange', acquire)
      window.removeEventListener('pageshow', acquire)
      void lock?.release().catch(() => {})
    }
  }, [active])
}
