import type { Server } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import { AccessToken, RoomServiceClient, TrackSource, TrackType } from 'livekit-server-sdk'
import { SignalRequest, SignalResponse, VideoQuality } from '@livekit/protocol'
import {
  fullHD,
  type Settings,
  canSee,
  cameraAllowed,
  seatForMedia,
  talking,
  type Game,
} from '../shared/model'

type MediaRoom = {
  settings: Settings
  broadcasting: () => boolean
  id: string
  game: Game
  error: boolean
  notify: () => void
}
const sources = (g: Game, seat: number, broadcast: boolean) => [
  ...(cameraAllowed(g, seat, broadcast) ? [TrackSource.CAMERA] : []),
  ...(talking(g, seat, broadcast) ? [TrackSource.MICROPHONE] : []),
]

// Only the server can request subscriptions. Re-encode known protobuf fields,
// including on ICE resume, so the SFU never receives client subscription lists.
export function filterSignal(data: Uint8Array, mic: boolean, camera = true, limitTo720 = false) {
  const msg = SignalRequest.fromBinary(data, { readUnknownFields: false })
  const { message: m } = msg
  if (m.case === 'syncState') m.value.subscription = undefined
  else if (m.case === 'trackSetting' && limitTo720) {
    // Keep an older or modified table client from requesting the OBS layer
    // by either explicit quality or pixel dimensions.
    if (m.value.width || m.value.height || m.value.quality > VideoQuality.MEDIUM) {
      m.value.width = 0
      m.value.height = 0
      m.value.quality = VideoQuality.MEDIUM
    }
  } else if (m.case === 'addTrack') {
    if (m.value.type === TrackType.AUDIO && (!mic || m.value.source !== TrackSource.MICROPHONE)) return
    if (m.value.type === TrackType.VIDEO && (!camera || m.value.source !== TrackSource.CAMERA)) return
  } else if (
    !m.case ||
    ![
      'offer',
      'answer',
      'trickle',
      'mute',
      'trackSetting',
      'leave',
      'updateLayers',
      'ping',
      'pingReq',
      'updateAudioTrack',
      'updateVideoTrack',
    ].includes(m.case)
  )
    return
  return msg.toBinary()
}

export function media(server: Server, url: string, key: string, secret: string) {
  const api = new RoomServiceClient(url, key, secret, { requestTimeout: 4 })
  const tickets = new Map<string, { room: MediaRoom; seat: number; close?: () => void }>()
  const queued = new Set<MediaRoom>(),
    running = new Set<MediaRoom>()
  const previous = new WeakMap<MediaRoom, Map<string, Set<string>>>()
  async function sync(r: MediaRoom, reset = false) {
    if (reset) previous.delete(r)
    queued.add(r)
    if (running.has(r)) return
    running.add(r)
    try {
      while (queued.delete(r)) {
        const participants = await api.listParticipants(r.id)
        const known = previous.get(r) ?? new Map<string, Set<string>>()
        previous.set(r, known)
        const g = r.game,
          broadcast = r.broadcasting()
        for (const sid of known.keys()) if (!participants.some((p) => p.sid === sid)) known.delete(sid)
        // Revoke obsolete tracks before opening the next player's microphone.
        const grants: Array<() => Promise<unknown>> = []
        const revoke: Array<Promise<unknown>> = []
        for (const p of participants) {
          const n = seatForMedia(g, Number(p.identity))
          if (+p.identity >= 0) {
            const allowed = sources(g, n, broadcast)
            const published = p.permission?.canPublishSources || []
            if (
              !!allowed.length !== p.permission?.canPublish ||
              allowed.length !== published.length ||
              allowed.some((x) => !published.includes(x))
            ) {
              const update = () =>
                api.updateParticipant(r.id, p.identity, {
                  permission: {
                    canPublish: !!allowed.length,
                    canPublishSources: allowed,
                    canSubscribe: true,
                    canPublishData: false,
                  },
                })
              if (published.every((x) => allowed.includes(x))) grants.push(update)
              else revoke.push(update())
            }
          }
          const all = participants
            .filter((x) => x !== p)
            .flatMap((x) => x.tracks.map((t) => ({ owner: seatForMedia(g, Number(x.identity)), t })))
          const wanted = new Set(
            all
              .filter(
                ({ owner, t }) =>
                  n !== -2 &&
                  canSee(g, n, owner) &&
                  (t.type === TrackType.AUDIO
                    ? talking(g, owner, n === -1)
                    : cameraAllowed(g, owner, n === -1)),
              )
              .map((x) => x.t.sid),
          )
          const before = known.get(p.sid)
          const remove = all
            .map((x) => x.t.sid)
            .filter((id) => !wanted.has(id) && (!before || before.has(id)))
          const add = [...wanted].filter((id) => !before?.has(id))
          if (remove.length) revoke.push(api.updateSubscriptions(r.id, p.identity, remove, false))
          if (add.length) grants.push(() => api.updateSubscriptions(r.id, p.identity, add, true))
          known.set(p.sid, wanted)
        }
        await Promise.all(revoke)
        if (g !== r.game || broadcast !== r.broadcasting()) {
          previous.delete(r)
          continue
        }
        await Promise.all(grants.map((f) => f()))
        if (r.error) {
          r.error = false
          r.notify()
        }
      }
    } catch {
      previous.delete(r)
      if (!r.error) {
        r.error = true
        r.notify()
      }
    } finally {
      running.delete(r)
      if (queued.has(r)) void sync(r)
    }
  }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 })
  server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url || '/', 'http://localhost')
    if (u.pathname !== '/rtc') return
    const token = u.searchParams.get('access_token') || ''
    const t = tickets.get(token)
    if (!t) {
      socket.destroy()
      return
    }
    const { room, seat } = t
    const access = new AccessToken(key, secret, { identity: String(seat), ttl: 90 })
    const allowed = sources(room.game, seatForMedia(room.game, seat), room.broadcasting())
    access.addGrant({
      roomJoin: true,
      room: room.id,
      canPublish: !!allowed.length,
      canPublishSources: allowed,
      canPublishData: false,
      canSubscribe: true,
    })
    void access
      .toJwt()
      .then((jwt) => {
        if (socket.destroyed) return
        if (tickets.get(token) !== t) {
          socket.destroy()
          return
        }
        wss.handleUpgrade(req, socket, head, (client) => {
          const upstream = new URL('/rtc', url.replace(/^http/, 'ws'))
          for (const name of [
            'reconnect',
            'sid',
            'sdk',
            'version',
            'protocol',
            'client_protocol',
            'browser',
            'os',
            'subscriber_allow_pause',
          ]) {
            const v = u.searchParams.get(name)
            if (v) upstream.searchParams.set(name, v)
          }
          upstream.searchParams.set('auto_subscribe', '0')
          upstream.searchParams.set('access_token', jwt)
          const lk = new WebSocket(upstream, { handshakeTimeout: 8000 })
          const close = () => {
            client.close()
            lk.close()
          }
          t.close?.()
          t.close = close
          client.on('error', close).on('close', () => lk.close())
          lk.on('error', close).on('close', () => client.close())
          client.on('message', (data, binary) => {
            if (!binary || lk.readyState !== WebSocket.OPEN) return
            try {
              const n = seatForMedia(room.game, seat)
              const safe = filterSignal(
                data as Buffer,
                talking(room.game, n, room.broadcasting()),
                cameraAllowed(room.game, n, room.broadcasting()),
                n !== -1 && fullHD(room.settings.quality) && room.settings.obsOnly1080,
              )
              if (safe) lk.send(safe)
            } catch {
              close()
            }
          })
          lk.on('message', (data) => {
            try {
              const { message: m } = SignalResponse.fromBinary(data as Buffer)
              // Never expose upstream LiveKit credentials to a browser.
              if (m.case === 'refreshToken') return
              if (client.readyState === WebSocket.OPEN) client.send(data)
              if (
                m.case === 'join' ||
                m.case === 'reconnect' ||
                m.case === 'trackPublished' ||
                m.case === 'trackUnpublished' ||
                m.case === 'update'
              ) {
                setTimeout(() => void sync(room, m.case === 'reconnect'), 90)
              }
            } catch {
              close()
            }
          })
        })
      })
      .catch(() => socket.destroy())
  })
  const poll = setInterval(() => {
    for (const room of new Set([...tickets.values()].filter((x) => x.close).map((x) => x.room)))
      void sync(room)
  }, 3000)
  poll.unref()
  return {
    tickets,
    sync,
    remove: (id: string, seat: number) =>
      api.removeParticipant(id, String(seat)).catch(() => {
        // The signalling socket has already closed. The SFU may have removed the peer first.
      }),
    health: () =>
      api.listRooms().then(
        () => true,
        () => false,
      ),
  }
}
