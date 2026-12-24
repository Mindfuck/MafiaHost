import { tr } from './i18n'
import { useEffect, useState, type RefObject } from 'react'
import { routeSound } from './sound'

export const canSelectOutput = typeof HTMLMediaElement.prototype.setSinkId === 'function'
export const outputPicker = (
  navigator.mediaDevices as MediaDevices & {
    selectAudioOutput?: () => Promise<MediaDeviceInfo>
  }
)?.selectAudioOutput?.bind(navigator.mediaDevices)

export function useOutputDevice(id: string, reset: () => void) {
  const [error, warn] = useState('')
  useEffect(() => {
    if (!id) return
    let live = true
    const failed = () => {
      if (!live) return
      warn(tr('Вихід недоступний. Звук повернуто на системний пристрій.'))
      reset()
    }
    const changed = async () => {
      const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => undefined)
      if (devices && !devices.some((d) => d.kind === 'audiooutput' && d.deviceId === id)) failed()
    }
    warn('')
    window.addEventListener('output-unavailable', failed)
    navigator.mediaDevices?.addEventListener('devicechange', changed)
    return () => {
      live = false
      window.removeEventListener('output-unavailable', failed)
      navigator.mediaDevices?.removeEventListener('devicechange', changed)
    }
  }, [id])
  useEffect(() => {
    let live = true
    void routeSound(id).catch(() => {
      if (live) window.dispatchEvent(new Event('output-unavailable'))
    })
    return () => {
      live = false
    }
  }, [id])
  return error
}

export function useSink(ref: RefObject<HTMLAudioElement | null>, id = '', source?: unknown) {
  useEffect(() => {
    const el = ref.current
    if (!el || !canSelectOutput || el.sinkId === id) return
    let live = true
    void el.setSinkId(id).catch(() => {
      if (live && id) window.dispatchEvent(new Event('output-unavailable'))
    })
    return () => {
      live = false
    }
  }, [id, source])
}
