import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { nights, type View } from '../../shared/model'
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

export function useLite() {
  const [prefers, setPrefers] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setPrefers(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [])
  const [light, switchMode] = useState(
    () =>
      new URLSearchParams(location.search).get('lite') === '1' ||
      localStorage.getItem('noirLite') === '1',
  )
  return {
    light,
    prefers,
    simplified: light || !!prefers,
    change: (on: boolean) => {
      switchMode(on)
      localStorage.setItem('noirLite', on ? '1' : '0')
    },
  }
}

export function useCardFX(v: View, stage: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const last = useRef(v.confirmed?.at)
  const visible = enabled && nights.includes(v.phase) && (v.user !== 'broadcast' || v.settings.obsNight)
  const end = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    if (!visible) end.current?.()
    return () => end.current?.()
  }, [visible])
  useLayoutEffect(() => {
    const c = v.confirmed
    if (!c || last.current === c.at) return
    last.current = c.at
    const kind = visible && decisionEffect(v)
    if (!kind || v.serverTime - c.at > 2500) return
    const tile = stage.current?.querySelector<HTMLElement>('[data-seat="' + c.target + '"]')
    if (tile) {
      end.current?.()
      end.current = playEffect(tile, kind)
    }
  }, [v, visible, stage])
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
        '.tile:not(.presenter,.unavailable,.drag-over)',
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
  }, [interactive, intro, stage])
}
