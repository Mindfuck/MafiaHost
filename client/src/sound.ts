import { useEffect, useRef, useState } from 'react'
import { nights, phases, type View } from '../../shared/model'

let ctx: AudioContext | undefined
export function unlock() {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
}
function tone(out: AudioNode, hz: number, time: number, volume: number, delay = 0) {
  const c = ctx!,
    o = c.createOscillator(),
    gain = c.createGain(),
    t = c.currentTime + delay
  o.type = 'sine'
  o.frequency.value = hz
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.035)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + time)
  o.connect(gain)
  gain.connect(out)
  o.start(t)
  o.stop(t + time + 0.03)
}
export function testSpeakers() {
  unlock()
  tone(ctx!.destination, 523, 0.32, 0.14)
  tone(ctx!.destination, 659, 0.4, 0.14, 0.3)
}
export function useSound(v: View | undefined, seconds: number, duck: boolean) {
  const [levels, change] = useState({ music: 17, sfx: 40 })
  const music = useRef<GainNode>(null),
    fx = useRef<GainNode>(null),
    files = useRef<Record<string, AudioBuffer>>({})
  const phase = v?.phase,
    id = v?.id
  const key = 'mafia-audio-' + v?.user
  useEffect(() => {
    if (!id || !v) return
    unlock()
    change(
      JSON.parse(localStorage.getItem(key) || 'null') || {
        sfx: v.settings.sfx ? 40 : 0,
        music: v.settings.music ? 17 : 0,
      },
    )
    const bg = ctx!.createGain(),
      s = ctx!.createGain()
    bg.connect(ctx!.destination)
    s.connect(ctx!.destination)
    music.current = bg
    fx.current = s
    const resume = () => unlock()
    window.addEventListener('pointerdown', resume)
    fetch('/sounds.json')
      .then((r) => r.json())
      .then((names: string[]) =>
        Promise.all(
          names.map(async (name) => {
            const buffer = await (await fetch('/assets/' + name)).arrayBuffer()
            files.current[name.split('.')[0]] = await ctx!.decodeAudioData(buffer)
          }),
        ),
      )
      .catch(() => {})
    return () => {
      window.removeEventListener('pointerdown', resume)
      bg.disconnect()
      s.disconnect()
    }
  }, [id])
  useEffect(() => {
    if (!music.current || !fx.current) return
    music.current.gain.setTargetAtTime((levels.music * (duck ? 0.35 : 1)) / 100, ctx!.currentTime, 0.24)
    fx.current.gain.value = levels.sfx / 100
  }, [levels, duck, id])
  function effect(name: string, hz: number, duration: number) {
    if (!fx.current) return
    const file = files.current['sfx/' + name]
    if (file) {
      const src = ctx!.createBufferSource()
      src.buffer = file
      src.connect(fx.current)
      src.start()
      return
    }
    tone(fx.current, hz, duration, 0.23)
    tone(fx.current, hz * 1.506, duration * 0.8, 0.11, 0.04)
  }
  useEffect(() => {
    if (!phase || !music.current) return
    const c = ctx!,
      track = c.createGain()
    track.connect(music.current)
    track.gain.value = 0
    track.gain.linearRampToValueAtTime(1, c.currentTime + 1.5)
    const night = nights.includes(phase)
    if (phase !== 'LOBBY')
      effect(
        phase === 'GAME_OVER' ? 'final' : night ? 'night' : 'day',
        phase === 'GAME_OVER' ? 440 : night ? 123 : 246,
        2.4,
      )
    const root = 82.41 * Math.pow(2, (Object.keys(phases).indexOf(phase) % 7) / 12)
    let count = 0,
      custom: AudioBufferSourceNode | undefined
    const bar = () => {
      const file = files.current['music/' + phase]
      if (file && !custom) {
        custom = c.createBufferSource()
        custom.buffer = file
        custom.loop = true
        custom.connect(track)
        custom.start()
      }
      if (custom) return
      const bass = root * [1, 0.75, 0.89, 0.667][count++ % 4]
      tone(track, bass, 5, 0.34)
      tone(track, bass * 2, 3, 0.09)
      tone(track, bass * (night ? 2.378 : 2.52), 2.4, 0.12, 1.25)
      tone(track, bass * 3, 2, 0.09, 2.25)
    }
    bar()
    const interval = setInterval(bar, 4200)
    return () => {
      clearInterval(interval)
      track.gain.setTargetAtTime(0, c.currentTime, 0.38)
      setTimeout(() => {
        custom?.stop()
        track.disconnect()
      }, 1700)
    }
  }, [phase])
  const fouls = v?.players.reduce((n, p) => n + p.fouls, 0) || 0,
    prior = useRef(0)
  useEffect(() => {
    if (fouls > prior.current) effect('foul', 155, 0.42)
    prior.current = fouls
  }, [fouls])
  useEffect(() => {
    if (v?.timer.end && seconds <= 10 && seconds > 0) effect('tick', 740, 0.11)
  }, [seconds])
  return {
    levels,
    volume: (k: 'music' | 'sfx', n: number) => {
      const value = { ...levels, [k]: n }
      change(value)
      localStorage.setItem(key, JSON.stringify(value))
    },
  }
}
