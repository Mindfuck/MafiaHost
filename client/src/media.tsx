import { useEffect, useRef, useState } from 'react'
import {
  Room,
  RoomEvent,
  Track,
  VideoPreset,
  VideoQuality,
  RemoteVideoTrack,
  type Participant,
} from 'livekit-client'
import type { Socket } from 'socket.io-client'
import { note } from './diagnostics'
import type { Codec, View } from '../../shared/model'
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

// LiveKit owns only a clone. A reconnect or unpublish must not destroy the
// preview, and checking a microphone must never send it to the room.
function usePublication(
  room: Room | undefined,
  input: MediaStreamTrack | undefined,
  source: Track.Source.Camera | Track.Source.Microphone,
) {
  const [error, warn] = useState('')
  useEffect(() => {
    warn('')
    if (!room || !input || input.readyState !== 'live') return
    const me = room.localParticipant
    const outgoing = input.clone()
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
    return () => {
      cancelled = true
      outgoing.stop()
      void publication
        .then((pub) => {
          if (pub.track && me.trackPublications.has(pub.trackSid)) return me.unpublishTrack(pub.track)
        })
        .catch(() => {})
    }
  }, [room, input, source])
  return error
}

// Report actual decoded frames from the control panel, never a local preview.
// Forward only the relevant publication ID back to each camera's owner.
function useVideoReceipt(v: View | undefined, room: Room | undefined, socket: Socket | null) {
  const [receipt, seen] = useState({ sid: '', at: 0 })
  const [slow, setSlow] = useState(false)
  const me = v?.me
  const hostOnline = v?.players.some((p) => p.seat === 0 && p.online)
  const sid = room?.localParticipant.getTrackPublication(Track.Source.Camera)?.trackSid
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

export function useMedia(
  v: View | undefined,
  camera: MediaStreamTrack | undefined,
  mic: MediaStreamTrack | undefined,
  socket: Socket | null,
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
        note('media.disconnected')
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
      RoomEvent.VideoPlaybackStatusChanged,
      RoomEvent.ConnectionStateChanged,
    ])
      r.on(event, tick)
    r.on(RoomEvent.Disconnected, failed)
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
      rtcConfig: ice ? { iceServers: [ice] } : undefined,
      maxRetries: 1,
    })
      .then(() => {
        if (dead) {
          void r.disconnect()
          return
        }
        note('media.connected')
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
  const videoError = usePublication(room, camera, Track.Source.Camera)
  const audioError = usePublication(
    room,
    allowed && room?.localParticipant.permissions?.canPublishSources.includes(2) ? mic : undefined,
    Track.Source.Microphone,
  )
  const receipt = useVideoReceipt(v, room, socket)
  useEffect(() => {
    if (!room) return
    function update() {
      for (const p of room!.remoteParticipants.values()) {
        const high = quality === 'high' || focus === +p.identity || duel.split(',').includes(p.identity)
        for (const t of p.videoTrackPublications.values()) {
          if (!t.isSubscribed) continue
          t.setEnabled(!document.hidden || seat === -1 || seat === 0)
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
