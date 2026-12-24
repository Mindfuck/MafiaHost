import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { View } from '../../shared/model'
import { decisionEffect, playEffect } from './effects'

export const Club = memo(function Club() {
  return (
    <div className="club" aria-hidden="true">
      <div className="skyline" />
      <div className="midnight" />
      <div className="shutters" />
      <div className="lamp" />
      <div className="haze" />
      <div className="dust" />
      <div className="moulding" />
    </div>
  )
})
export const Brass = memo(function Brass() {
  return (
    <div className="brass" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <span />
    </div>
  )
})

export function useLite(defaultOn = true, key = 'noirLite') {
  const [prefers, setPrefers] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setPrefers(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [])
  const [choice, switchMode] = useState(() => localStorage.getItem(key))
  const light =
    new URLSearchParams(location.search).get('lite') === '1' ||
    (choice === null ? !defaultOn : choice === '1')
  return {
    prefers,
    simplified: light || prefers,
    change: (on: boolean | undefined) => {
      const value = on === undefined ? null : on ? '1' : '0'
      switchMode(value)
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    },
    custom: choice !== null,
  }
}

// Wait for the real seat movements, then a short stretch of unchanged layout.
// No idle RAF loop. Resizing, a superseding action or leaving the table cancels it.
export function afterLayout(root: HTMLElement, run: () => void, minimum = 0) {
  const start = performance.now()
  let quiet = start,
    frame = 0
  const observer = new ResizeObserver(() => {
    quiet = performance.now()
  })
  observer.observe(root)
  function check() {
    const now = performance.now()
    if (
      root
        .getAnimations({ subtree: true })
        .some((a) => a.id === 'seat-shift' && a.playState !== 'finished')
    )
      quiet = now
    if (now - quiet < 165 || now - start < minimum) frame = requestAnimationFrame(check)
    else {
      observer.disconnect()
      if (root.isConnected) run()
    }
  }
  frame = requestAnimationFrame(check)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  }
}

// React cleans up this callback ref if a new phase supersedes a pending overlay.
export function settleOverlay(el: HTMLElement | null) {
  const root = el?.closest('.table:not([data-lite])')
  if (!el || !(root instanceof HTMLElement)) return
  el.dataset.settling = ''
  return afterLayout(root, () => {
    delete el.dataset.settling
  })
}

export function useCardFX(v: View, stage: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [reveal, show] = useState<number>()
  const c = v.confirmed
  const allowed =
    v.user === 'host' || (v.user === 'broadcast' ? v.settings.obsNight : !!c?.actors.includes(v.me))
  const kind = allowed && decisionEffect(v)
  const at = c?.at
  const last = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const root = stage.current
    if (!root || !c || !kind || last.current === c.at || v.serverTime - c.at > 3600) return
    const tile = root.querySelector<HTMLElement>('[data-seat="' + c.target + '"]')
    let end: (() => void) | undefined
    let timer: number
    function finished() {
      if (!v.inspection || v.user === 'host') return
      timer = window.setTimeout(
        () => {
          show(at)
          timer = window.setTimeout(() => show(undefined), 2550)
        },
        enabled ? 120 : 0,
      )
    }
    const cancel = afterLayout(root, () => {
      last.current = c.at
      if (enabled && tile) end = playEffect(tile, kind, finished)
      else finished()
    })
    return () => {
      cancel()
      end?.()
      clearTimeout(timer)
      show(undefined)
    }
  }, [stage, at, kind, enabled, v.phase])
  const interactive = enabled && (v.user !== 'broadcast' || v.id === 'preview')
  const intro = !!v.meeting && v.user === 'broadcast' && v.settings.obsNight
  useEffect(() => {
    const root = stage.current
    if (!root || !interactive) return
    let item: HTMLElement | undefined,
      frame = 0,
      x = 0,
      y = 0
    function reset() {
      cancelAnimationFrame(frame)
      frame = 0
      if (item) {
        item.removeAttribute('data-tilt')
        for (const k of ['--tilt', '--glint']) item.style.removeProperty(k)
        item = undefined
      }
    }
    function move(e: PointerEvent) {
      if (e.pointerType !== 'mouse' || e.buttons) return reset()
      const tile = (e.target as Element).closest<HTMLElement>(
        '.tile:not(.presenter,.unavailable,.drag-over,.movable,.can-pick)',
      )
      if (tile !== item) reset()
      if (!tile) return
      item = tile
      x = e.clientX
      y = e.clientY
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (!item) return
          const box = item.getBoundingClientRect()
          if (!box.width || !box.height) return
          const dx = Math.max(-1, Math.min(1, ((x - box.left) / box.width) * 2 - 1))
          const dy = Math.max(-1, Math.min(1, ((y - box.top) / box.height) * 2 - 1))
          item.style.setProperty(
            '--tilt',
            [-dy, dx, 0, Math.min(4.8, Math.hypot(dx, dy) * 4) + 'deg'].join(' '),
          )
          item.style.setProperty('--glint', 50 * dx + 50 + '%')
          item.dataset.tilt = ''
        })
    }
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerdown', reset)
    root.addEventListener('pointerleave', reset)
    return () => {
      reset()
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerdown', reset)
      root.removeEventListener('pointerleave', reset)
    }
  }, [interactive, intro, stage, v.phase, v.speaker])
  return allowed && at !== undefined && at === reveal
}
