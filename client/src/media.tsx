import { useEffect, useRef, useState } from 'react'
import {
  Room,
  RoomEvent,
  Track,
  VideoPreset,
  VideoQuality,
  ConnectionState,
  ParticipantEvent,
  type Participant,
} from 'livekit-client'
import { Mic, MicOff, Video, VideoOff, ArrowRight } from 'lucide-react'
import { Brand } from './main'
import type { Codec, View } from '../../shared/model'
export interface Devices {
  mic: boolean
  cam: boolean
  audio: string
  video: string
}
export const audioDefaults = { noiseSuppression: true, autoGainControl: true, echoCancellation: true }
export async function capabilities() {
  const codecs: Codec[] = ['h264']
  for (const c of ['vp9', 'av1'] as const) {
    try {
      const contentType = 'video/' + c
      if (
        !RTCRtpSender.getCapabilities('video')?.codecs.some(
          (x) => x.mimeType.toLowerCase() === contentType,
        )
      )
        continue
      const res = await navigator.mediaCapabilities.decodingInfo({
        type: 'webrtc' as MediaDecodingType,
        video: { contentType, width: 1280, height: 720, bitrate: 2000000, framerate: 30 },
      })
      if (res.supported && res.powerEfficient && res.smooth) codecs.push(c)
    } catch {
      /* Prefer a widely interoperable codec when capability probing fails. */
    }
  }
  return codecs
}
export function CheckIn({ join, error }: { join: (name: string, d: Devices) => void; error: string }) {
  const [name, set] = useState(localStorage.mafiaName || ''),
    [d, edit] = useState<Devices>({ mic: true, cam: true, video: '', audio: '' }),
    [devices, list] = useState<MediaDeviceInfo[]>([]),
    [msg, warn] = useState('')
  const video = useRef<HTMLVideoElement>(null),
    meter = useRef<HTMLMeterElement>(null)
  useEffect(() => {
    let dead = false,
      stream: MediaStream | undefined,
      ctx: AudioContext | undefined,
      raf = 0
    warn('')
    async function open() {
      if (!d.cam && !d.mic) return
      try {
        if (!navigator.mediaDevices) throw Error()
        const res = await navigator.mediaDevices.getUserMedia({
          video: d.cam && { deviceId: d.video || undefined },
          audio: d.mic && { ...audioDefaults, deviceId: d.audio || undefined },
        })
        if (dead) {
          res.getTracks().forEach((t) => t.stop())
          return
        }
        stream = res
        if (video.current) video.current.srcObject = res
        list(await navigator.mediaDevices.enumerateDevices())
        if (!dead && d.mic) {
          ctx = new AudioContext()
          const a = ctx.createAnalyser()
          a.fftSize = 512
          ctx.createMediaStreamSource(res).connect(a)
          const bytes = new Uint8Array(a.frequencyBinCount)
          function level() {
            a.getByteFrequencyData(bytes)
            if (meter.current) meter.current.value = Math.max(...bytes)
            raf = requestAnimationFrame(level)
          }
          level()
        }
      } catch {
        if (!dead)
          warn(
            'Немає доступу до пристрою. Дозвольте камеру й мікрофон у браузері або вимкніть їх для входу.',
          )
      }
    }
    void open()
    return () => {
      dead = true
      stream?.getTracks().forEach((t) => t.stop())
      cancelAnimationFrame(raf)
      void ctx?.close()
    }
  }, [d])
  return (
    <div className="center prejoin">
      <form
        className="box pad"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) {
            localStorage.mafiaName = name.trim()
            join(name.trim(), d)
          }
        }}
      >
        <Brand />
        <h2>Приєднатися до гри</h2>
        <div className="mirror">
          <video muted autoPlay playsInline ref={video} hidden={!d.cam} />
          <div className="row">
            <button type="button" aria-label="Мікрофон" onClick={() => edit({ ...d, mic: !d.mic })}>
              {d.mic ? <Mic /> : <MicOff />}
            </button>
            <button type="button" aria-label="Камера" onClick={() => edit({ ...d, cam: !d.cam })}>
              {d.cam ? <Video /> : <VideoOff />}
            </button>
          </div>
        </div>
        <meter min="0" max="255" ref={meter} hidden={!d.mic} />
        <div className="row">
          {(['video', 'audio'] as const).map((k, i) => (
            <select
              aria-label={i ? 'Мікрофон' : 'Камера'}
              key={k}
              value={d[k]}
              onChange={(e) => edit({ ...d, [k]: e.target.value })}
            >
              <option value="">{i ? 'Мікрофон' : 'Камера'}</option>
              {devices
                .filter((x) => x.kind === k + 'input')
                .map((x, j) => (
                  <option key={j} value={x.deviceId}>
                    {x.label || '№' + (j + 1)}
                  </option>
                ))}
            </select>
          ))}
        </div>
        <label>
          Ваш нікнейм
          <input
            autoFocus
            required
            maxLength={24}
            value={name}
            onChange={(e) => set(e.target.value)}
            placeholder="Введіть ім’я"
          />
        </label>
        {(error || msg) && <p className="alert">{error || msg}</p>}
        <button className="primary">
          Сісти за стіл <ArrowRight />
        </button>
      </form>
    </div>
  )
}
export function useMedia(
  v: View | undefined,
  d: Devices,
  ticket: string,
  ice: RTCIceServer | undefined,
) {
  const [room, set] = useState<Room>(),
    [rev, bump] = useState(0),
    [msg, warn] = useState(''),
    [tries, retry] = useState(0)
  const codec = v?.codec,
    quality = v?.settings.quality,
    seat = v?.me
  const allowed = v?.players.find((p) => p.seat === seat)?.mic
  const focus = v?.speaker || 0,
    duel = v?.phase === 'DUEL' ? v.duel.join(',') : ''
  useEffect(() => {
    if (!ticket || !codec) return
    let dead = false,
      timer = 0
    const low = quality === 'low',
      max = quality === 'high'
    const r = new Room({
      singlePeerConnection: false,
      dynacast: true,
      adaptiveStream: false,
      audioCaptureDefaults: { ...audioDefaults, deviceId: d.audio || undefined },
      videoCaptureDefaults: {
        deviceId: d.video || undefined,
        resolution: { width: 1280, height: 720, frameRate: 30 },
      },
      publishDefaults: {
        dtx: true,
        red: true,
        videoCodec: codec,
        simulcast: !max,
        videoEncoding: { maxBitrate: 2500000, maxFramerate: 30 },
        videoSimulcastLayers: low
          ? [new VideoPreset(320, 180, 170000, 15)]
          : [new VideoPreset(320, 180, 160000, 15), new VideoPreset(854, 480, 650000, 30)],
      },
    })
    const tick = () => {
      if (!dead) bump((x) => x + 1)
    }
    const failed = () => {
      if (!dead && !timer) {
        warn('Медіазв’язок перервано. Повторюємо…')
        timer = window.setTimeout(() => retry((x) => x + 1), 6000)
      }
    }
    for (const event of [
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.ParticipantPermissionsChanged,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.Reconnected,
      RoomEvent.AudioPlaybackStatusChanged,
    ])
      r.on(event, tick)
    r.on(RoomEvent.Disconnected, failed)
    r.connect(location.origin.replace(/^http/, 'ws'), ticket, {
      autoSubscribe: true,
      rtcConfig: ice ? { iceServers: [ice] } : undefined,
      maxRetries: 1,
    })
      .then(() => {
        if (dead) {
          void r.disconnect()
          return
        }
        set(r)
        warn('')
        tick()
      })
      .catch(failed)
    return () => {
      dead = true
      clearTimeout(timer)
      set(undefined)
      void r.disconnect()
    }
  }, [ticket, codec, quality, tries])
  useEffect(() => {
    if (!room || seat === -1 || room.state !== ConnectionState.Connected) return
    const me = room.localParticipant
    let active = true
    const failed = () => {
      if (active) warn('Перевірте доступ браузера до камери та мікрофона')
    }
    void me
      .setCameraEnabled(d.cam)
      .then((pub) => {
        if (pub?.track) pub.track.mediaStreamTrack.contentHint = 'motion'
      })
      .catch(failed)
    const audio = () =>
      void me
        .setMicrophoneEnabled(!!allowed && d.mic && !!me.permissions?.canPublishSources.includes(2))
        .catch(failed)
    audio()
    me.on(ParticipantEvent.ParticipantPermissionsChanged, audio)
    return () => {
      active = false
      me.off(ParticipantEvent.ParticipantPermissionsChanged, audio)
    }
  }, [room, d.cam, d.mic, allowed, seat])
  useEffect(() => {
    if (!room) return
    function update() {
      for (const p of room!.remoteParticipants.values()) {
        const high = quality === 'high' || focus === +p.identity || duel.split(',').includes(p.identity)
        for (const t of p.videoTrackPublications.values()) {
          if (!t.isSubscribed) continue
          t.setEnabled(!document.hidden || seat === -1)
          t.setVideoQuality(
            high ? VideoQuality.HIGH : quality === 'low' ? VideoQuality.LOW : VideoQuality.MEDIUM,
          )
        }
      }
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [room, focus, duel, quality, rev, seat])
  return {
    room,
    msg,
    retry: () => {
      warn('')
      retry((n) => n + 1)
    },
  }
}
export function participant(room: Room | undefined, seat: number) {
  return room?.localParticipant.identity === String(seat)
    ? room.localParticipant
    : room?.remoteParticipants.get(String(seat))
}
export function Camera({ p }: { p?: Participant }) {
  const ref = useRef<HTMLVideoElement>(null)
  const track = p?.getTrackPublication(Track.Source.Camera)?.videoTrack
  useEffect(() => {
    const el = ref.current
    if (!track || !el) return
    track.attach(el)
    return () => {
      track.detach(el)
    }
  }, [track])
  return (
    <video
      ref={ref}
      muted
      playsInline
      autoPlay
      hidden={!track || track.isMuted}
      className={p?.isLocal ? 'mirrored' : ''}
    />
  )
}
export function Voice({ p, balance }: { p?: Participant; balance: boolean }) {
  const audio = p?.getTrackPublication(Track.Source.Microphone)?.audioTrack
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!audio || !el || p?.isLocal) return
    audio.attach(el)
    // Reduce loud peers locally while preserving the remote media.
    const id = setInterval(() => {
      el.volume = balance ? Math.min(1, 0.22 / Math.max(0.01, p?.audioLevel || 0)) : 1
    }, 180)
    return () => {
      clearInterval(id)
      audio.detach(el)
    }
  }, [audio, balance, p])
  return <audio autoPlay ref={ref} />
}
