import type { CSSProperties } from 'react'

// Only microphone gain has a boost segment above unity.
export function percentTrack(value: number, min = 0, max = 100, unity = max) {
  return {
    className: 'volume-track',
    min,
    max,
    value,
    'aria-valuetext': value + '%',
    style: {
      '--volume': (100 * (value - min)) / (max - min) + '%',
      '--unity': (100 * (unity - min)) / (max - min) + '%',
    } as CSSProperties,
  }
}
