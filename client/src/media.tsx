import { useEffect, useRef, useState } from 'react'
import {
  Room,
  RoomEvent,
  ConnectionQuality,
  Track,
  RemoteVideoTrack,
  RemoteAudioTrack,
  type RemoteParticipant,
  type Participant,
} from 'livekit-client'
import type { Socket } from 'socket.io-client'
import { frameStyle } from './Devices'
import type { CameraStyle } from '../../shared/model'
import { LinkBudget } from './connection'
import { useSink } from './output'
import { unlock } from './sound'
import { note } from './diagnostics'
import { encodings, receiveLayer } from './videoProfile'
import { fullHD, mediaSeat, type Codec, type View } from '../../shared/model'
export async function capabilities() {
  const codecs: Codec[] = ['h264']
  if (/Android/i.test(navigator.userAgent)) return codecs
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
      // A hardware decoder alone (e.g. AV1 on Apple silicon) is not a usable publisher.
      if (!res.supported || !res.powerEfficient || !res.smooth) continue
      const sender = await navigator.mediaCapabilities.encodingInfo({
        type: 'webrtc' as MediaEncodingType,
        video: { contentType, width: 1280, height: 720, bitrate: 2000000, framerate: 30 },
      })
      if (sender.supported && sender.smooth && sender.powerEfficient) codecs.push(c)
    } catch {
      /* Prefer a widely interoperable codec when capability probing fails. */
    }
  }
  return codecs
}

// LiveKit owns only a clone. A reconnect or unpublish must not destroy the
// preview, and checking a microphone must never send it to the room.
function usePublication(
  room: Room | undefined,
  input: MediaStreamTrack | undefined,
  source: Track.Source.Camera | Track.Source.Microphone,
  mobileQuality?: 'low' | 'full' | 'hd',
) {
  const sender = useRef<MediaStreamTrack | null>(null)
  const [error, warn] = useState('')
  const [attempt, republish] = useState(0)
  useEffect(() => {
    warn('')
    if (!room || !input || input.readyState !== 'live') return
    const me = room.localParticipant
    const outgoing = input.clone()
    sender.current = outgoing
    if (source === Track.Source.Camera) outgoing.contentHint = 'motion'
    const publication = me.publishTrack(outgoing, { source })
    let cancelled = false
    void publication.catch(() => {
      outgoing.stop()
      if (!cancelled)
        note(source === Track.Source.Camera ? 'video.publish.error' : 'audio.publish.error')
      if (!cancelled)
        warn(
          source === Track.Source.Camera
            ? 'Камера працює, але відео не передається'
            : 'Не вдалося передати звук у кімнату',
        )
    })
    const check = window.setInterval(() => {
      if (document.hidden || room.state !== 'connected' || cancelled) return
      const published = me.getTrackPublication(source)?.track?.mediaStreamTrack
      if (!published || published.readyState === 'ended') republish((i) => i + 1)
    }, 10000)
    return () => {
      clearInterval(check)
      sender.current = null
      cancelled = true
      outgoing.stop()
      void publication
        .then((pub) => {
          if (pub.track && me.trackPublications.has(pub.trackSid)) return me.unpublishTrack(pub.track)
        })
        .catch(() => {})
    }
  }, [room, input, source, attempt])
  // A clone can keep independent constraints. Adapt both tracks in place
  // without republishing or interrupting audio when the network changes.
  useEffect(() => {
    if (!mobileQuality || !input || !sender.current) return
    const low = mobileQuality === 'low',
      hd = mobileQuality === 'hd'
    for (const track of [input, sender.current]) {
      void track
        .applyConstraints({
          width: { ideal: low ? 640 : hd ? 1920 : 1280 },
          height: { ideal: low ? 360 : hd ? 1080 : 720 },
          frameRate: { ideal: low ? 15 : 24 },
        })
        .catch(() => {})
    }
  }, [room, input, source, attempt, mobileQuality])
  return error
}

// Report actual decoded frames from the control panel, never a local preview.
// Forward only the relevant publication ID back to each camera's owner.
function useVideoReceipt(v: View | undefined, room: Room | undefined, socket: Socket | null) {
  const [receipt, seen] = useState({ sid: '', at: 0 })
  const [slow, setSlow] = useState(false)
  const me = v?.me
  const hostOnline = v?.players.some((p) => p.seat === 0 && p.online)
  const sid =
    v?.players.find((p) => p.seat === me)?.camera &&
    room?.localParticipant.getTrackPublication(Track.Source.Camera)?.trackSid
  useEffect(() => {
    if (!room || !socket || me !== 0) return
    let closed = false
    const counts = new WeakMap<RemoteVideoTrack, number>()
    async function check() {
      const frames: { seat: number; sid: string }[] = []
      await Promise.all(
        Array.from(room!.remoteParticipants.values(), async (p) => {
          const pub = p.getTrackPublication(Track.Source.Camera)
          const track = pub?.videoTrack
          if (!(track instanceof RemoteVideoTrack) || !pub || pub.isMuted) return
          const stats = await track.getReceiverStats().catch(() => undefined)
          if (!stats?.framesDecoded || stats.framesDecoded === counts.get(track)) return
          counts.set(track, stats.framesDecoded)
          frames.push({ seat: Number(p.identity), sid: pub.trackSid })
        }),
      )
      if (!closed && frames.length) socket!.volatile.emit('videoFrames', frames)
    }
    const timer = setInterval(() => void check(), 2500)
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [room, socket, me])
  useEffect(() => {
    if (!socket || !sid || !me || me < 0 || !hostOnline) return
    const confirm = (id: string) => {
      if (id === sid) seen({ sid, at: Date.now() })
    }
    socket.on('videoReceived', confirm)
    return () => {
      socket.off('videoReceived', confirm)
    }
  }, [sid, me, hostOnline, socket])
  useEffect(() => {
    setSlow(false)
    if (!socket || !sid || !me || me < 0 || !hostOnline) return
    const t = setTimeout(() => {
      setSlow(true)
      socket.volatile.emit('refreshMedia')
    }, 12000)
    return () => clearTimeout(t)
  }, [sid, me, hostOnline, socket, receipt])
  if (!sid || !me || me < 0) return
  if (!hostOnline) return 'Пульт офлайн'
  if (slow) return 'Немає підтвердження від пульта'
  return receipt.sid === sid && Date.now() - receipt.at < 12000
    ? 'Пульт отримує відео'
    : 'Перевіряємо відео…'
}

// Only route the microphone through Web Audio when a gain adjustment was requested.
function useGain(input: MediaStreamTrack | undefined, level: number) {
  const [output, setOutput] = useState<{
    source: MediaStreamTrack
    track: MediaStreamTrack
    gain: GainNode
  }>()
  const adjust = level !== 100
  useEffect(() => {
    if (!input || !adjust) return
    const ctx = unlock()
    const source = ctx.createMediaStreamSource(new MediaStream([input]))
    const gain = ctx.createGain()
    const sink = ctx.createMediaStreamDestination()
    gain.gain.value = level / 100
    source.connect(gain).connect(sink)
    const [track] = sink.stream.getAudioTracks()
    setOutput({ source: input, track, gain })
    return () => {
      track.stop()
      source.disconnect()
      gain.disconnect()
      setOutput(undefined)
    }
  }, [input, adjust])
  useEffect(() => {
    if (output) output.gain.gain.setTargetAtTime(level / 100, output.gain.context.currentTime, 0.02)
  }, [level, output])
  return adjust ? (output?.source === input ? output?.track : undefined) : input
}
export function useMedia(
  v: View | undefined,
  camera: MediaStreamTrack | undefined,
  mic: MediaStreamTrack | undefined,
  socket: Socket | null,
  ticket: string,
  ice: RTCIceServer | undefined,
  micLevel = 100,
) {
  const [room, set] = useState<Room>(),
    [rev, bump] = useState(0),
    [msg, warn] = useState(''),
    [tries, retry] = useState(0)
  const [budget, adapt] = useState(0)
  const relayRetry = useRef(false)
  const handheld = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
  const codec = v?.codec,
    quality = v?.settings.quality,
    seat = v?.me
  const self = v?.players.find((p) => p.seat === seat)
  const allowed = v?.publishing?.mic ?? self?.mic
  const audio = useGain(allowed ? mic : undefined, micLevel)
  const focus = v ? mediaSeat(v, v.speaker) : 0,
    duel = v?.phase === 'DUEL' ? v.duel.map((n) => mediaSeat(v, n)).join(',') : ''
  useEffect(() => {
    if (!ticket || !codec) return
    let dead = false,
      timer = 0

    const link = new LinkBudget()
    const network = (
      navigator as Navigator & {
        connection?: EventTarget & { saveData?: boolean; effectiveType?: string }
      }
    ).connection
    const constrained = () =>
      !!network?.saveData || ['2g', 'slow-2g'].includes(network?.effectiveType || '')
    const restrict = () => {
      if (constrained()) adapt(link.sample(true, true))
    }
    adapt(0)
    restrict()
    network?.addEventListener('change', restrict)
    const r = new Room({
      singlePeerConnection: false,
      dynacast: true,
      adaptiveStream: false,
      publishDefaults: {
        dtx: true,
        red: true,
        videoCodec: codec,
        simulcast: true,
        ...encodings(quality ?? 'balance', handheld),
      },
    })
    const tick = () => {
      if (!dead) bump((x) => x + 1)
    }
    let signalled = false,
      connected = false
    const relay = !!ice && relayRetry.current
    r.on(RoomEvent.SignalConnected, () => {
      signalled = true
      note('media.signal')
    })
    const failed = () => {
      if (!dead && !timer) {
        note('media.disconnected')
        if (signalled && !connected) note('media.ice.failed')
        relayRetry.current = !!ice && !relay && !connected
        warn(
          signalled && !connected
            ? 'Лобі доступне, але WebRTC не з’єднався. ' +
                (relayRetry.current
                  ? 'Пробуємо через TURN.'
                  : 'Ведучому варто перевірити доступ до локальної мережі, порти LiveKit та TURN. Повторюємо…')
            : 'Медіазв’язок перервано. Повторюємо…',
        )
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
      RoomEvent.VideoPlaybackStatusChanged,
      RoomEvent.ConnectionStateChanged,
    ])
      r.on(event, tick)
    r.on(RoomEvent.Disconnected, failed)
    function resync() {
      if (dead || document.hidden) return
      socket?.volatile.emit('refreshMedia')
      void r.startAudio().catch(() => {})
      void r.startVideo().catch(() => {})
      tick()
    }
    r.on(RoomEvent.Reconnected, resync)
    // A user may have left the setup dialog before the media transport was ready.
    // Unlock playback again on the next explicit gesture when the browser requires it.
    function unlockPlayback() {
      if (!dead && r.state === 'connected' && (!r.canPlaybackAudio || !r.canPlaybackVideo)) {
        void r.startAudio().catch(() => {})
        void r.startVideo().catch(() => {})
      }
    }
    document.addEventListener('pointerup', unlockPlayback)
    let check = 0
    function wake() {
      clearTimeout(check)
      if (document.hidden) return
      resync()
      check = window.setTimeout(() => {
        if (!dead && !document.hidden && r.state !== 'connected' && r.state !== 'reconnecting') failed()
      }, 7000)
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('pageshow', wake)
    // Re-request subscriptions after a stalled decode. Rebuild the peer
    // connection only if all expected remote video remains frozen.
    const counts = new WeakMap<
      RemoteVideoTrack,
      { framesDecoded: number; framesDropped: number; packetsLost?: number; packetsReceived?: number }
    >()
    let stalled = 0,
      inspecting = false
    const watchdog = window.setInterval(async () => {
      if (dead || inspecting || document.hidden || r.state !== 'connected' || !r.canPlaybackVideo) return
      inspecting = true
      try {
        let moving = false,
          expected = false,
          dropped = 0,
          decoded = 0,
          lost = 0,
          received = 0
        for (const peer of r.remoteParticipants.values()) {
          const track = peer.getTrackPublication(Track.Source.Camera)?.videoTrack
          if (!(track instanceof RemoteVideoTrack) || track.isMuted) continue
          const stats = await track.getReceiverStats().catch(() => undefined)
          if (stats?.framesDecoded === undefined) continue
          expected = true
          const prev = counts.get(track)
          if (stats.framesDecoded !== (prev?.framesDecoded ?? 0)) moving = true
          if (prev) {
            decoded += Math.max(0, stats.framesDecoded - prev.framesDecoded)
            dropped += Math.max(0, (stats.framesDropped || 0) - (prev.framesDropped || 0))
            lost += Math.max(0, (stats.packetsLost || 0) - (prev.packetsLost || 0))
            received += Math.max(0, (stats.packetsReceived || 0) - (prev.packetsReceived || 0))
          }
          counts.set(track, stats)
        }
        if (dead || document.hidden) return
        const poor = r.localParticipant.connectionQuality === ConnectionQuality.Poor
        const loss = lost / Math.max(1, lost + received)
        const overload = dropped > 8 && dropped > decoded * 0.12
        adapt(
          link.sample(
            poor || overload || (lost > 5 && loss > 0.04) || (expected && !moving),
            constrained() || (lost > 10 && loss > 0.12),
          ),
        )
        stalled = expected && !moving ? stalled + 1 : 0
        if (stalled === 2) resync()
        if (stalled >= 4) {
          note('media.retry')
          retry((n) => n + 1)
        }
      } finally {
        inspecting = false
      }
    }, 6000)
    r.on(RoomEvent.TrackSubscriptionFailed, () => {
      if (dead) return
      socket?.volatile.emit('refreshMedia')
      note('subscription.error')
      warn('Не вдалося отримати медіа. Перевірте з’єднання.')
    })
    r.on(RoomEvent.TrackSubscribed, () => {
      if (!dead) warn('')
    })
    note('media.connecting')
    r.connect(location.origin.replace(/^http/, 'ws'), ticket, {
      autoSubscribe: true,
      rtcConfig: ice ? { iceServers: [ice], iceTransportPolicy: relay ? 'relay' : 'all' } : undefined,
      maxRetries: 1,
    })
      .then(() => {
        if (dead) {
          void r.disconnect()
          return
        }
        connected = true
        relayRetry.current = false
        note('media.connected')
        set(r)
        resync()
        warn('')
        tick()
      })
      .catch(failed)
    return () => {
      dead = true
      clearTimeout(timer)
      clearTimeout(check)
      clearInterval(watchdog)
      network?.removeEventListener('change', restrict)
      window.removeEventListener('online', wake)
      window.removeEventListener('pageshow', wake)
      document.removeEventListener('pointerup', unlockPlayback)
      document.removeEventListener('visibilitychange', wake)
      set(undefined)
      void r.disconnect()
    }
  }, [ticket, codec, quality, tries])
  // LiveKit calculates its simulcast ladder once at publication. Negotiate
  // Full HD on the existing track before cloning it, never reopen the camera.
  const hd = fullHD(quality)
  const [prepared, ready] = useState<MediaStreamTrack>()
  useEffect(() => {
    if (!hd || !camera) return
    let cancelled = false
    void camera
      .applyConstraints({
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: handheld ? 24 : 30 },
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) ready(camera)
      })
    return () => {
      cancelled = true
    }
  }, [camera, hd, handheld])
  const videoError = usePublication(
    room,
    (v?.publishing?.camera ?? self?.camera) &&
      room?.localParticipant.permissions?.canPublishSources.includes(1)
      ? !hd || prepared === camera
        ? camera
        : undefined
      : undefined,
    Track.Source.Camera,
    handheld ? (budget > 0 || quality === 'low' ? 'low' : hd ? 'hd' : 'full') : undefined,
  )
  const audioError = usePublication(
    room,
    allowed && room?.localParticipant.permissions?.canPublishSources.includes(2) ? audio : undefined,
    Track.Source.Microphone,
  )
  const receipt = useVideoReceipt(v, room, socket)
  const allow1080 = seat === -1 || v?.settings.obsOnly1080 === false
  useEffect(() => {
    if (!room) return
    function update() {
      for (const p of room!.remoteParticipants.values()) {
        const primary = (focus > 0 && focus === +p.identity) || duel.split(',').includes(p.identity)
        const compact = handheld && room!.remoteParticipants.size >= 5
        const desired = receiveLayer(quality ?? 'balance', primary, allow1080, budget, compact)
        for (const t of p.videoTrackPublications.values()) {
          t.setEnabled(!document.hidden || seat === -1 || seat === 0)
          t.setVideoQuality(desired)
        }
      }
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [room, focus, duel, quality, rev, seat, budget, handheld, allow1080])
  return {
    room,
    reduced: budget > 0,
    msg: msg || videoError || audioError,
    receipt,
    resume: () => {
      void room?.startAudio().catch(() => {})
      void room?.startVideo().catch(() => {})
    },
    retry: () => {
      note('media.retry')
      warn('')
      socket?.volatile.emit('refreshMedia')
      retry((n) => n + 1)
    },
  }
}
export function participant(room: Room | undefined, seat: number) {
  return room?.localParticipant.identity === String(seat)
    ? room.localParticipant
    : room?.remoteParticipants.get(String(seat))
}
export function Camera({ p, frame, final }: { p?: Participant; frame?: CameraStyle; final?: boolean }) {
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
  // A publication can stay subscribed after a camera has stopped delivering frames.
  useEffect(() => {
    const el = ref.current
    if (!el || !final || !track) return
    const source = track.mediaStreamTrack
    let frames = -1
    const refresh = () => {
      const count = el.getVideoPlaybackQuality?.().totalVideoFrames || el.currentTime
      const live =
        source.readyState === 'live' &&
        !source.muted &&
        !el.paused &&
        el.readyState >= 2 &&
        el.videoWidth > 0 &&
        frames !== count
      frames = count
      el.toggleAttribute('data-playing', live)
    }
    refresh()
    const timer = window.setInterval(refresh, 3000)
    el.addEventListener('playing', refresh)
    source.addEventListener('mute', refresh)
    source.addEventListener('ended', refresh)
    return () => {
      clearInterval(timer)
      el.removeEventListener('playing', refresh)
      source.removeEventListener('mute', refresh)
      source.removeEventListener('ended', refresh)
      el.removeAttribute('data-playing')
    }
  }, [track, final])
  return (
    <video
      ref={ref}
      muted
      playsInline
      autoPlay
      hidden={!track || track.isMuted}
      style={frameStyle(frame)}
      data-local={p?.isLocal || undefined}
    />
  )
}
export function Voice({
  p,
  balance,
  volume,
  output,
}: {
  output?: string
  p?: RemoteParticipant
  balance: boolean
  volume: number
}) {
  // Never attach a local capture or gain/denoise output to the speaker sink.
  const track = p?.getTrackPublication(Track.Source.Microphone)?.audioTrack
  const audio = track instanceof RemoteAudioTrack && !p?.isLocal ? track : undefined
  const ref = useRef<HTMLAudioElement>(null)
  useSink(ref, output, audio)
  useEffect(() => {
    const el = ref.current
    if (!audio || !el) return
    audio.attach(el)
    return () => {
      el.pause()
      audio.detach(el)
      el.srcObject = null
    }
  }, [audio])
  useEffect(() => {
    const el = ref.current
    if (!audio || !el) return
    // Volume changes must not detach the track or restart playback.
    const update = () => {
      el.volume = Math.min(
        1,
        (volume / 100) * (balance ? Math.min(1, 0.22 / Math.max(0.01, p?.audioLevel || 0)) : 1),
      )
    }
    update()
    const id = setInterval(update, 180)
    return () => clearInterval(id)
  }, [audio, balance, p, volume])
  return audio ? <audio autoPlay ref={ref} data-peer={p?.identity} /> : null
}
