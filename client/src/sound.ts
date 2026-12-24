import { useEffect, useRef, useState } from 'react'
import { nights, type View } from '../../shared/model'

let ctx: AudioContext | undefined
export function unlock() {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return ctx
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
// Music, cues and speaker tests share one bus. A separate output element
// also works in browsers that can route media elements but not AudioContext.
let bus: GainNode | undefined
let bridge: HTMLAudioElement | undefined
let version = 0
function speakers() {
  const c = unlock()
  if (!bus) {
    bus = c.createGain()
    bus.connect(c.destination)
  }
  return bus
}
export async function routeSound(id: string) {
  const change = ++version
  if (!ctx && !id) return
  const out = speakers()
  const c = ctx! as AudioContext & { setSinkId?: (id: string) => Promise<void> }
  if (typeof c.setSinkId === 'function') {
    await c.setSinkId(id)
    return
  }
  if (bridge) {
    bridge.pause()
    bridge.srcObject = null
    bridge = undefined
  }
  out.disconnect()
  out.connect(c.destination)
  if (!id) return
  const audio = new Audio()
  await audio.setSinkId(id)
  if (change !== version) return
  const destination = c.createMediaStreamDestination()
  audio.srcObject = destination.stream
  await audio.play()
  if (change !== version) {
    audio.pause()
    audio.srcObject = null
    return
  }
  bridge = audio
  out.disconnect()
  out.connect(destination)
}
export function testSpeakers() {
  unlock()
  tone(speakers(), 523, 0.32, 0.14)
  tone(speakers(), 659, 0.4, 0.14, 0.3)
}
export const defaultLevels = { music: 5, sfx: 40 }
export function useSound(v: View | undefined, seconds: number, duck: boolean) {
  const [levels, change] = useState(defaultLevels)
  const music = useRef<GainNode>(null),
    fx = useRef<GainNode>(null),
    files = useRef<Record<string, AudioBuffer>>({})
  const [customFiles, setCustom] = useState<Record<string, string>>({})
  const phase = v?.phase,
    id = v?.id
  const key = 'mafia-audio-' + v?.user
  useEffect(() => {
    if (!id || !v) return
    unlock()
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    change({
      sfx: saved?.sfx ?? (v.settings.sfx ? defaultLevels.sfx : 0),
      music: saved?.music ?? defaultLevels.music,
    })
    const bg = ctx!.createGain(),
      s = ctx!.createGain()
    bg.gain.value = 0
    bg.connect(speakers())
    s.connect(speakers())
    music.current = bg
    fx.current = s
    const resume = () => unlock()
    window.addEventListener('pointerdown', resume)
    fetch('/sounds.json')
      .then((r) => r.json())
      .then((names: string[]) => {
        setCustom(
          Object.fromEntries(
            names
              .filter((n) => n.startsWith('music/'))
              .map((n) => [n.slice(6).split('.')[0], '/assets/' + n]),
          ),
        )
        return Promise.all(
          names
            .filter((n) => n.startsWith('sfx/'))
            .map(async (name) => {
              const buffer = await (await fetch('/assets/' + name)).arrayBuffer()
              files.current[name.split('.')[0]] = await ctx!.decodeAudioData(buffer)
            }),
        )
      })
      .catch(() => {})
    return () => {
      window.removeEventListener('pointerdown', resume)
      bg.disconnect()
      s.disconnect()
    }
  }, [id])
  useEffect(() => {
    if (!music.current || !fx.current) return
    music.current.gain.cancelScheduledValues(ctx!.currentTime)
    if (!v?.settings.music) music.current.gain.setValueAtTime(0, ctx!.currentTime)
    else
      music.current.gain.setTargetAtTime(
        (levels.music * (duck ? 0.35 : 1)) / 100,
        ctx!.currentTime,
        0.24,
      )
    fx.current.gain.value = levels.sfx / 100
  }, [levels, duck, id, v?.settings.music])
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
  const dark = phase && (nights.includes(phase) || phase === 'WAKE')
  const score =
    v?.settings.music &&
    phase &&
    (customFiles[phase] || '/assets/score/' + (dark ? 'jazzy-detective' : 'mellow-cafe-vibe') + '.mp3')
  useEffect(() => {
    if (!phase || phase === 'LOBBY') return
    const name = phase === 'GAME_OVER' ? 'final' : dark ? 'night' : 'day'
    if (files.current['sfx/' + name]) effect(name, 0, 0)
  }, [phase])
  useEffect(() => {
    if (!score || !music.current || !ctx) return
    const c = ctx,
      track = c.createGain(),
      audio = new Audio(score)
    const source = c.createMediaElementSource(audio)
    audio.loop = true
    source.connect(track).connect(music.current)
    track.gain.value = 0
    track.gain.linearRampToValueAtTime(1, c.currentTime + 1.2)
    const play = () => {
      if (audio.paused) void audio.play().catch(() => {})
    }
    play()
    window.addEventListener('pointerdown', play)
    return () => {
      window.removeEventListener('pointerdown', play)
      track.gain.cancelScheduledValues(c.currentTime)
      track.gain.setTargetAtTime(0, c.currentTime, 0.21)
      setTimeout(() => {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
        source.disconnect()
        track.disconnect()
      }, 980)
    }
  }, [score, id])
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
