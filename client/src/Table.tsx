import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { io, type Socket } from 'socket.io-client'
import {
  Check,
  Bug,
  AudioLines,
  CircleHelp,
  Copy,
  Lock,
  LockOpen,
  UserMinus,
  Mic,
  MicOff,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Settings2,
  SkipForward,
  Undo2,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react'
import {
  alive,
  nights,
  modes,
  phases,
  reactions,
  claims,
  mediaSeat,
  roles,
  statuses,
  type Action,
  type User,
  type View,
} from '../../shared/model'
import { Brand, Modal } from './main'
import { ReportDialog } from './Report'
import { captureTable } from './reportImage'
import { note } from './diagnostics'
import { Art, Grid, Summary } from './Grid'
import { capabilities, participant, useMedia, Voice } from './media'
import { DeviceCheck, useInputs, type Devices } from './Devices'
import { unlock, useSound } from './sound'

const names = {
  LOBBY: 'Роздати ролі',
  DEAL: 'Перша ніч',
  DAY: 'Почати промови',
  SPEECH: 'Наступний',
  VOTE: 'Підрахувати голоси',
  DUEL: 'Переголосувати',
  DAWN: 'Почати день',
  GAME_OVER: 'Фінал',
}
type Act = (type: string, extra?: Omit<Action, 'type'>) => void
const label = (n: number | undefined) => (n === 0 ? 'Без пострілу' : n ? '№' + n : '…')
function Choice({
  v,
  act,
  actor,
  select,
}: {
  v: View
  act: Act
  actor: number
  select: (seat: number) => void
}) {
  const host = v.user === 'host',
    day = v.phase === 'VOTE',
    me = v.players.find((p) => p.seat === v.me)
  const mode = day ? v.settings.dayMode : v.settings.nightMode
  const nomination =
    ['DAY', 'SPEECH'].includes(v.phase) &&
    (host || (!!me && alive(me) && (v.phase === 'DAY' || v.speaker === v.me)))
  if (!nomination && (!v.actors.length || (!host && !v.actors.includes(v.me)))) return null
  const proposed = v.pending[v.me]
  const showAgreement = !day && !nomination && v.phase === 'MAFIA' && v.actors.length > 1
  const overview = (
    <div className="decision-list" data-private>
      {v.actors.map((n) => (
        <span key={n}>
          №{n} → {v.pending[n] !== undefined ? '? ' + label(v.pending[n]) : label(v.actions[n])}
        </span>
      ))}
    </div>
  )
  if (!day && !nomination && host && mode === 'AUTO') return overview
  if (!nomination && !host && mode !== 'AUTO')
    return (
      <>
        {showAgreement && overview}
        {proposed !== undefined ? (
          <div className="row" data-private>
            Ціль · {label(proposed)}
            <button onClick={() => act('accept')}>Підтвердити</button>
            <button onClick={() => act('cancel')}>Скасувати</button>
          </div>
        ) : (
          <small data-private>
            {v.actions[v.me] !== undefined
              ? 'Обрано · ' + label(v.actions[v.me])
              : 'Очікуйте на ведучого'}
          </small>
        )}
      </>
    )
  const targets = nomination
    ? v.players
        .filter((p) => p.seat && alive(p) && p.seat !== (host ? v.speaker : v.me))
        .map((p) => p.seat)
    : (v.targetsByActor?.[actor] ?? v.targets)
  return (
    <>
      {showAgreement && overview}
      <div className="row wrapline options" data-private={(!nomination && !day) || undefined}>
        <strong>{nomination ? 'Виставити' : day ? 'Голосувати' : 'Ціль'}</strong>
        {host && !nomination && (
          <select aria-label="Хто діє" value={actor} onChange={(e) => select(+e.target.value)}>
            {v.actors.map((n) => (
              <option key={n} value={n}>
                №{n} → {v.pending[n] !== undefined ? '? ' + label(v.pending[n]) : label(v.actions[n])}
              </option>
            ))}
          </select>
        )}
        {targets.map((n) => (
          <button
            key={n}
            aria-pressed={
              nomination ? v.nominees.includes(n) : v.actions[actor] === n || v.pending[actor] === n
            }
            className={
              (nomination ? v.nominees.includes(n) : v.actions[actor] === n || v.pending[actor] === n)
                ? 'chosen'
                : ''
            }
            onClick={() =>
              nomination ? act('nominate', { target: n }) : act('pick', { seat: actor, target: n })
            }
          >
            {n || 'Без пострілу'}
          </button>
        ))}
        {host && !nomination && (
          <button title="Прибрати вибір" onClick={() => act('clear', { seat: actor })}>
            <X />
          </button>
        )}
      </div>
    </>
  )
}

function nextLabel(v: View) {
  const another = v.queue?.slice(1).find((n) => v.players.some((p) => p.seat === n && alive(p)))
  if (v.phase === 'SPEECH' || v.phase === 'DEFENSE') {
    if (another) return 'Слово №' + another
    if (!v.nominees.length) return 'Почати ніч'
    return v.phase === 'SPEECH' ? 'Почати самозахист' : 'Почати голосування'
  }
  if (v.phase === 'WAKE') return 'Завершити ніч'
  if (v.phase === 'MAFIA' && v.settings.peaceful && v.intro) return 'Почати день'
  if (nights.includes(v.phase))
    return v.nextNight ? 'Підтвердити → ' + phases[v.nextNight] : 'Підтвердити й розбудити місто'
  return names[v.phase as keyof typeof names] || 'Наступна фаза'
}

function Deal({ v, act }: { v: View; act: Act }) {
  const waiting = v.players.filter((p) => p.seat && !p.role)
  const [selected, choose] = useState(0)
  const current = waiting.find((p) => p.seat === selected) ?? waiting[0]
  if (!current) return null
  return (
    <div className="row wrapline dealing" data-private>
      <select aria-label="Кому роздати" value={current.seat} onChange={(e) => choose(+e.target.value)}>
        {waiting.map((p) => (
          <option key={p.seat} value={p.seat}>
            №{p.seat} · {p.name}
          </option>
        ))}
      </select>
      <select
        aria-label="Видати роль"
        value=""
        onChange={(e) => {
          if (e.target.value) act('give', { seat: current.seat, value: e.target.value })
        }}
      >
        <option value="">Оберіть роль…</option>
        {v.dealOptions?.map((r) => (
          <option key={r} value={r}>
            {roles[r]}
          </option>
        ))}
      </select>
      <button onClick={() => act('give', { seat: current.seat })}>Випадкова карта</button>
      <button onClick={() => act('dealRest')}>Роздати решту · {waiting.length}</button>
    </div>
  )
}

function Edit({ v, seat, act, close }: { v: View; seat: number; act: Act; close: () => void }) {
  const [confirming, confirm] = useState(false)
  const [lock, setLock] = useState(false)
  const p = v.players.find((p) => p.seat === seat)
  if (!p) return <p>Місце вільне</p>
  if (v.kicked?.includes(seat)) return <p>Гравця виключено. Доступ до кімнати відкликано.</p>
  if (confirming)
    return (
      <div className="editor">
        <strong>Виключити гравця «{p.name}» з кімнати?</strong>
        <small>
          З’єднання буде розірвано. Повернути доступ через скасування ходу неможливо.
          {v.phase === 'LOBBY' ? ' Місце звільниться.' : ' Гравець вибуде без заміни.'}
        </small>
        {v.phase === 'LOBBY' && !v.locked && (
          <>
            <label className="row">
              <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
              Також закрити лобі
            </label>
            {!lock && (
              <small>Поки лобі відкрите, гравець зможе зайти знову за гостьовим посиланням.</small>
            )}
          </>
        )}
        <div className="row wrapline">
          <button onClick={() => confirm(false)}>Назад</button>
          <button
            className="primary"
            onClick={() => {
              act('remove', { seat, value: lock })
              close()
            }}
          >
            Виключити
          </button>
        </div>
      </div>
    )
  return (
    <div className="editor">
      <div className="row wrapline">
        <button
          aria-pressed={!!p.muted}
          className={p.muted ? 'chosen' : ''}
          onClick={() => act('muted', { seat, value: !p.muted })}
        >
          {p.muted ? <Mic /> : <MicOff />}
          {p.muted ? 'Дозволити мікрофон' : 'Вимкнути мікрофон'}
        </button>
        <button
          aria-pressed={!!p.hidden}
          className={p.hidden ? 'chosen' : ''}
          onClick={() => act('hidden', { seat, value: !p.hidden })}
        >
          {p.hidden ? <Video /> : <VideoOff />}
          {p.hidden ? 'Дозволити камеру' : 'Вимкнути камеру'}
        </button>
      </div>
      <label>
        Гучність гравця для всіх · {p.level ?? 100}%
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={p.level ?? 100}
          onChange={(e) => act('level', { seat, value: +e.target.value })}
        />
      </label>
      {v.phase === 'LOBBY' && (
        <label>
          Номер за столом
          <select
            value={p.seat}
            onChange={(e) => {
              act('swap', { seat, target: +e.target.value })
              close()
            }}
          >
            {Array.from({ length: v.settings.seats }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                №{n} · {v.players.find((p) => p.seat === n)?.name || 'Вільно'}
              </option>
            ))}
          </select>
          <small>Якщо місце зайняте, гравці поміняються номерами.</small>
        </label>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={v.streamer === seat}
          onChange={(e) => act('streamer', { seat: e.target.checked ? seat : undefined })}
        />
        Стрімер · залишити в OBS після вибуття
      </label>
      {p.role && v.phase !== 'DEAL' && (
        <label>
          Роль
          <select value={p.role} onChange={(e) => act('role', { seat, value: e.target.value })}>
            {Object.entries(roles).map(([k, r]) => (
              <option key={k} value={k}>
                {r}
              </option>
            ))}
          </select>
        </label>
      )}
      {v.phase !== 'LOBBY' && (
        <>
          {' '}
          <label>
            Статус
            <select value={p.status} onChange={(e) => act('status', { seat, value: e.target.value })}>
              {Object.entries(statuses).map(([k, r]) => (
                <option key={k} value={k}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            Фоли
            {Array.from({ length: v.settings.fouls + 1 }, (_, i) => (
              <button
                key={i}
                className={p.fouls === i ? 'chosen' : ''}
                onClick={() => act('fouls', { seat, value: i })}
              >
                {i}
              </button>
            ))}
          </div>
        </>
      )}
      {v.phase === 'SPEECH' && (
        <button
          onClick={() => {
            act('speaker', { seat })
            close()
          }}
        >
          Надати слово
        </button>
      )}
      {!p.online && v.phase !== 'LOBBY' && (
        <button onClick={() => act('status', { seat, value: 'ELIMINATED_DISCONNECT' })}>
          Вилучити через дисконект
        </button>
      )}
      <button className="danger" onClick={() => confirm(true)}>
        <UserMinus />
        Виключити гравця
      </button>
    </div>
  )
}
function useClock(v?: View) {
  const [time, set] = useState(Date.now()),
    delta = useRef(0)
  useEffect(() => {
    if (v) {
      delta.current = v.serverTime - Date.now()
      set(v.serverTime)
    }
  }, [v])
  useEffect(() => {
    const t = setInterval(() => set(Date.now() + delta.current), 250)
    return () => clearInterval(t)
  }, [])
  const timer = v?.timer
  return timer?.end ? Math.max(0, Math.ceil((timer.end - time) / 1000)) : timer?.seconds || 0
}
export default function Table({ id, user }: { id: string; user: User }) {
  const host = user === 'host',
    obs = user === 'broadcast',
    key = 'seat-' + id
  const [mix, mixer] = useState(false)
  const [capture, setCapture] = useState<Promise<string | null>>()
  const [kicked, markKicked] = useState(false)
  const [v, set] = useState<View>(),
    [ticket, grant] = useState(''),
    [reportKey, setReportKey] = useState(''),
    [ice, turn] = useState<RTCIceServer>(),
    [error, warn] = useState(''),
    [lost, status] = useState(false)
  // A join acknowledgement can save the token before the first state arrives.
  // Keep the preview tracks alive throughout that gap, even across renders.
  const [returning, setReturning] = useState(() => user === 'play' && !!localStorage.getItem(key))
  const [devices, edit] = useState<Devices>({ cam: true, mic: true, audio: '', video: '' }),
    [dialog, show] = useState(host || returning ? 'devices' : ''),
    [actor, select] = useState(0),
    [seat, choose] = useState(0),
    [bubbles, pop] = useState<Record<number, string>>({}),
    [balance, normalize] = useState(false)
  const socket = useRef<Socket>(null),
    guest = useRef(''),
    obsLink = useRef('')
  const [volumes, setVolumes] = useState<Record<number, number>>({})
  const [claim, toggleClaim] = useState(false)
  const [summary, showSummary] = useState(false)
  const [copyText, copied] = useState('')
  const me = v?.players.find((p) => p.seat === v.me)
  const previousDevices = useRef<Devices>({ cam: false, mic: false, video: '', audio: '' })
  const prejoin = user === 'play' && !v && !returning
  const checking = dialog === 'devices'
  const inputs = useInputs(
    devices,
    !obs && (!!v || prejoin),
    prejoin || checking || !!me?.mic,
    prejoin || checking || !!me?.camera,
  )
  useEffect(() => {
    if (!me?.muted && !me?.hidden) return
    edit((d) => ({ ...d, cam: me.hidden ? false : d.cam, mic: me.muted ? false : d.mic }))
  }, [me?.muted, me?.hidden])
  useEffect(() => {
    toggleClaim(false)
    showSummary(false)
  }, [v?.phase])
  const deviceError = inputs.video.error
    ? 'Камера · ' + inputs.video.error
    : inputs.audio.error
      ? 'Мікрофон · ' + inputs.audio.error
      : ''
  const { room, msg, retry, resume, receipt } = useMedia(
    v,
    checking ? undefined : inputs.video.track,
    checking ? undefined : inputs.audio.track,
    socket.current,
    ticket,
    ice,
    volumes[me?.mediaSeat ?? me?.seat ?? 0] ?? 100,
  )
  const blocked = room?.canPlaybackAudio === false || room?.canPlaybackVideo === false
  useEffect(() => {
    if (blocked) note('playback.blocked')
  }, [blocked])
  useEffect(() => {
    if (receipt === 'Пульт отримує відео') note('video.received')
    if (receipt === 'Немає підтвердження від пульта') note('video.unconfirmed')
  }, [receipt])
  function checkDevices() {
    previousDevices.current = devices
    show('devices')
  }
  function closeCheck(apply: boolean) {
    if (!apply) edit(previousDevices.current)
    show('')
    unlock()
    resume()
  }
  const seconds = useClock(v),
    { levels, volume } = useSound(v, seconds, !!participant(room, 0)?.isSpeaking)
  const who = host ? (v?.actors.includes(actor) ? actor : v?.actors[0] || 0) : v?.me || 0
  const act: Act = (type, extra) => {
    if (socket.current?.connected) socket.current.emit('act', { type, ...extra })
  }
  function join(name = '') {
    if (name) {
      show('')
      unlock()
    }
    const sock = socket.current ?? io({ transports: ['websocket'], autoConnect: false })
    socket.current = sock
    sock.removeAllListeners()
    const start = async () => {
      note('socket.connected')
      const token = user === 'play' ? localStorage.getItem(key) || '' : location.hash.slice(1)
      sock.emit(
        'join',
        { id, user, token, name, codecs: await capabilities() },
        (res: {
          error?: string
          ticket: string
          reportKey?: string
          token: string
          ice?: RTCIceServer
          obsPath?: string
          guestUrl: string
        }) => {
          if (res.error) {
            sock.disconnect()
            if (user === 'play' && token) {
              localStorage.removeItem(key)
              setReturning(false)
            }
            warn(res.error)
            return
          }
          if (user === 'play') localStorage.setItem(key, res.token)
          if (res.obsPath) obsLink.current = new URL(res.obsPath, location.href).href
          guest.current = new URL(res.guestUrl, location.href).href
          turn(res.ice)
          note('seat.joined')
          setReportKey(res.reportKey || '')
          grant(res.ticket)
          warn('')
          status(false)
        },
      )
    }
    sock
      .on('connect', start)
      .on('connect_error', () => {
        note('socket.error')
        status(true)
      })
      .on('kicked', () => {
        localStorage.removeItem(key)
        markKicked(true)
        edit({ cam: false, mic: false, audio: '', video: '' })
        grant('')
        set(undefined)
        sock.disconnect()
      })
      .on('disconnect', (reason) => {
        setReportKey('')
        note('socket.disconnected')
        status(true)
        grant('')
        if (reason === 'io server disconnect') {
          set(undefined)
          warn('Сеанс завершено або відкрито в іншій вкладці')
        }
      })
      .on('state', (state: View) => {
        set(state)
        if (user === 'play') setReturning(true)
      })
      .on('reportAccess', setReportKey)
      .on('warning', warn)
      .on('reaction', ({ seat, value }) => {
        pop((old) => ({ ...old, [seat]: value }))
        setTimeout(() => pop((old) => ({ ...old, [seat]: '' })), 2000)
      })
    if (sock.connected) void start()
    else sock.connect()
  }
  useEffect(() => {
    if (user !== 'play' || localStorage.getItem(key)) join()
    return () => {
      socket.current?.disconnect()
    }
  }, [])
  useEffect(() => {
    if (obs) {
      const toggle = (e: KeyboardEvent) => {
        if (e.code === 'KeyM') mixer((x) => !x)
      }
      window.addEventListener('keydown', toggle)
      return () => window.removeEventListener('keydown', toggle)
    }
    if (!host || !v || dialog) return
    function keydown(e: KeyboardEvent) {
      if ((e.target as Element).matches('input,select,textarea') || e.repeat) return
      if (e.code === 'Space' && !nights.includes(v!.phase) && v!.phase !== 'WAKE') {
        e.preventDefault()
        act('timer')
      } else if (e.code === 'KeyN') act('next')
      else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        act(e.shiftKey ? 'redo' : 'undo')
      } else if (e.code === 'KeyY' && e.ctrlKey) act('redo')
      else if (e.key === '?') show('help')
      else if (/^\d$/.test(e.key)) {
        const target = Number(e.key) + (e.altKey ? 10 : 0) || 10
        if (who && (v?.phase === 'VOTE' || v?.settings.nightMode !== 'AUTO'))
          act('pick', { seat: who, target })
        else if (v?.phase === 'SPEECH') act('speaker', { seat: target })
        else {
          choose(target)
          show('edit')
        }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [v, who, dialog])
  useEffect(() => {
    if (!error || !v) return
    const t = setTimeout(() => warn(''), 4500)
    return () => clearTimeout(t)
  }, [error, v])
  if (kicked)
    return (
      <div className="center">
        <Brand />
        <h2>Ведучий виключив вас із кімнати</h2>
        <small>З’єднання розірвано. Камеру й мікрофон вимкнено.</small>
      </div>
    )
  if (!v && returning && !error)
    return (
      <div className="center">
        <Brand />
        Повертаємося до столу…
      </div>
    )
  if (!v)
    return user === 'play' ? (
      <DeviceCheck guest {...{ devices, edit, inputs, error }} confirm={join} />
    ) : (
      <div className="center">
        <Brand />
        <p>{error || 'Підключення…'}</p>
      </div>
    )
  const settings = v.settings,
    night = nights.includes(v.phase),
    final = v.phase === 'GAME_OVER'
  const links = [
    ['Гості', guest.current],
    ['Пульт', location.href],
    ['OBS', obsLink.current],
  ]
  const untimed = night || v.phase === 'WAKE' || v.phase === 'DEAL' || v.phase === 'LOBBY'
  const first =
    v.settings.mustNominate && v.phase === 'SPEECH' && v.first === v.speaker && !v.firstNomination
  const sender = me?.seat === v.streamer && me && !alive(me) && me.status !== 'ELIMINATED_DISCONNECT'
  const current = v.players.find((p) => p.seat === seat)
  const time =
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  const sound = (
    <div className="sound-mixer">
      {v.players.map((p) => {
        const n = mediaSeat(v, p.seat)
        return (
          <label className="row" key={n}>
            {p.seat === v.me ? 'Мій мікрофон' : p.seat ? '№' + p.seat + ' · ' + p.name : 'Ведучий'}
            <input
              type="range"
              min="0"
              max={p.seat === v.me ? 150 : 100}
              value={volumes[n] ?? 100}
              onChange={(e) => setVolumes((old) => ({ ...old, [n]: +e.target.value }))}
            />
            <button onClick={() => setVolumes((old) => ({ ...old, [n]: (old[n] ?? 100) ? 0 : 100 }))}>
              {volumes[n] ?? 100}%
            </button>
          </label>
        )
      })}
      {(['sfx', 'music'] as const).map((k) => (
        <label key={k} className="row">
          {k === 'sfx' ? 'Ефекти' : 'Музика'}
          <input
            type="range"
            min={0}
            max={100}
            value={levels[k]}
            onChange={(e) => volume(k, +e.target.value)}
          />
          <button onClick={() => volume(k, levels[k] ? 0 : k === 'sfx' ? 40 : 17)}>{levels[k]}%</button>
        </label>
      ))}
    </div>
  )
  return (
    <div
      className={'table ' + (obs ? 'obs ' : '') + (night ? 'night' : '')}
      style={{ '--accent': settings.accent } as CSSProperties}
    >
      {me?.role && (
        <div className="role-scene">
          <Art role={me.role} theme={settings.theme} seat={me.seat} />
        </div>
      )}
      {v.players
        .filter((p) => p.mic && p.seat !== v.me)
        .map((p) => (
          <Voice
            key={p.seat}
            p={participant(room, mediaSeat(v, p.seat))}
            balance={balance}
            volume={((p.level ?? 100) * (volumes[mediaSeat(v, p.seat)] ?? 100)) / 100}
          />
        ))}
      {!obs && (
        <div className="row between bar">
          {settings.logo ? <img className="logo" src={settings.logo} /> : <Brand />}
          <div className="row phase">
            <b>
              {night || v.phase === 'WAKE' ? 'Ніч' : 'День'}{' '}
              {night || v.phase === 'WAKE' ? v.nightNumber || v.day : v.day}
            </b>
            <strong>{v.phase === 'LOBBY' && v.locked ? 'Лобі закрито' : phases[v.phase]}</strong>
            {!!v.speaker && <b>№{v.speaker}</b>}
            {!final && !untimed && <time>{time}</time>}
          </div>
          <div className="row">
            {host && v.phase === 'LOBBY' && (
              <button
                title={v.locked ? 'Відкрити лобі' : 'Закрити лобі'}
                aria-pressed={!!v.locked}
                className={v.locked ? 'chosen' : ''}
                onClick={() => act('lock', { value: !v.locked })}
              >
                {v.locked ? <Lock /> : <LockOpen />}
                <span>{v.locked ? 'Відкрити лобі' : 'Закрити лобі'}</span>
              </button>
            )}
            {host && (
              <button
                title="Запросити гостей"
                onClick={async () => {
                  await navigator.clipboard.writeText(guest.current)
                  warn('Посилання для гостей скопійовано')
                }}
              >
                <Copy />
                <span>Запросити</span>
              </button>
            )}
            {me?.role && (
              <button className="role-badge" data-private onClick={() => show('role')}>
                <Art role={me.role} seat={me.seat} theme={settings.theme} />
                {roles[me.role]}
              </button>
            )}
            <button
              title="Повідомити про проблему"
              aria-label="Повідомити про проблему"
              onClick={(event) => {
                const table = event.currentTarget.closest<HTMLElement>('.table')
                if (table) setCapture(captureTable(table))
                show('report')
              }}
            >
              <Bug />
            </button>
            <button title="Довідка" onClick={() => show('help')}>
              <CircleHelp />
            </button>
            <button title="Налаштування" onClick={() => show('settings')}>
              <Settings2 />
            </button>
          </div>
        </div>
      )}
      {final && !obs && summary ? (
        <Summary v={v} award={(seat) => act('mvp', { seat })} />
      ) : (
        <Grid
          {...{ v, room, bubbles }}
          choose={(n) => {
            choose(n)
            show('edit')
          }}
        />
      )}
      {!obs && (
        <>
          {final && (
            <div className="row between final-line">
              <strong>{v.winner}</strong>
              <button onClick={() => showSummary(!summary)}>
                {summary ? 'Показати стіл' : 'Підсумки гри'}
              </button>
            </div>
          )}
          {host && v.phase === 'DEAL' && <Deal v={v} act={act} />}
          {v.phase === 'DEAL' && !host && !me?.role && (
            <small>Ведучий роздає карти… Камери й мікрофони гравців вимкнені.</small>
          )}
          {v.phase === 'DEAL' && me?.role && (
            <div className="deal">
              <Art seat={me.seat} role={me.role} theme={settings.theme} />
              <h2>{roles[me.role]}</h2>
            </div>
          )}
          {!checking && (lost || error || msg || deviceError || v.mediaError || blocked) && (
            <div className="row toast">
              {lost
                ? 'Перепідключення…'
                : error ||
                  msg ||
                  deviceError ||
                  (v.mediaError ? 'Немає зв’язку з LiveKit' : 'Браузер призупинив відтворення')}
              {msg && <button onClick={retry}>Повторити</button>}
              {deviceError && <button onClick={checkDevices}>Перевірити</button>}
              {blocked && <button onClick={resume}>Відтворити</button>}
            </div>
          )}
          {me?.seat !== 0 && v.intel.length > 0 && <small data-private>{v.intel.at(-1)}</small>}
          {me?.seat === v.streamer && (
            <small className="warn">
              {sender
                ? 'Ваші камера й голос доступні лише в OBS'
                : 'Ви стрімер. Після вибуття ваші увімкнені пристрої лишаються в OBS.'}
            </small>
          )}
          {(me?.muted || me?.hidden) && (
            <small>
              Ведучий вимкнув{' '}
              {[me.muted && 'мікрофон', me.hidden && 'камеру'].filter(Boolean).join(' і ')}.
            </small>
          )}
          {host && v.nightSummary && (
            <div className="decision-list" data-private>
              {v.nightSummary.map((item) => (
                <span key={item}>{item}</span>
              ))}
            </div>
          )}
          {host && v.nextIssue && <small className="warn next-hint">{v.nextIssue}</small>}
          {first && v.me === v.speaker && (
            <small className="warn">Виставте іншого гравця на голосування.</small>
          )}
          <Choice v={v} act={act} actor={who} select={select} />
          <div className="row controls">
            <button
              title="Мікрофон"
              disabled={!me?.mic}
              onClick={() =>
                inputs.audio.error ? inputs.audio.retry() : edit({ ...devices, mic: !devices.mic })
              }
            >
              {me?.mic && inputs.audio.track ? <Mic /> : <MicOff />}
            </button>
            <button
              title="Камера"
              disabled={!me?.camera}
              onClick={() =>
                inputs.video.error ? inputs.video.retry() : edit({ ...devices, cam: !devices.cam })
              }
            >
              {inputs.video.track ? <Video /> : <VideoOff />}
            </button>
            <button title="Перевірка пристроїв" onClick={checkDevices}>
              <AudioLines />
            </button>
            {receipt && !sender && !final && (
              <small className="receipt" role="status">
                {receipt}
              </small>
            )}
            {host ? (
              <>
                <button title="Скасувати" disabled={!v.undo} onClick={() => act('undo')}>
                  <Undo2 />
                </button>
                <button title="Повторити крок" disabled={!v.redo} onClick={() => act('redo')}>
                  <Redo2 />
                </button>
                {v.phase === 'LOBBY' && (
                  <button onClick={() => act('manualDeal')}>Роздати по черзі</button>
                )}
                {!final && (
                  <>
                    {!untimed && (
                      <>
                        <button title="Старт або пауза" onClick={() => act('timer')}>
                          {v.timer.end && seconds ? <Pause /> : <Play />}
                        </button>
                        <button title="Скинути час" onClick={() => act('timer', { value: 'reset' })}>
                          <RotateCcw />
                        </button>
                        <button onClick={() => act('timer', { value: 'add' })}>+15 с</button>
                      </>
                    )}
                    <button className="primary" disabled={!!v.nextIssue} onClick={() => act('next')}>
                      {nextLabel(v)}
                      <SkipForward />
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <strong>
                  №{v.me} · <span data-private>{me?.name}</span>
                </strong>
                {!night && !final && v.phase !== 'DEAL' && me && alive(me) && (
                  <>
                    <button
                      onClick={() => toggleClaim(!claim)}
                      aria-expanded={claim}
                      title="Заявити роль"
                    >
                      🎭 Роль
                    </button>
                    {claim && (
                      <div className="claims box">
                        {claims.map((value) => (
                          <button
                            key={value}
                            onClick={() => {
                              act('react', { value })
                              toggleClaim(false)
                            }}
                          >
                            {value}
                          </button>
                        ))}
                      </div>
                    )}
                    {reactions.map((value) => (
                      <button key={value} onClick={() => act('react', { value })}>
                        {value}
                      </button>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
      {obs && mix && (
        <Modal title="Звук OBS" close={() => mixer(false)}>
          {sound}
        </Modal>
      )}
      {dialog === 'report' && !obs && v.reports ? (
        <ReportDialog
          target={v.reports}
          role={host ? 'host' : 'play'}
          access={reportKey}
          capture={capture}
          close={() => {
            setCapture(undefined)
            show('')
          }}
        />
      ) : checking ? (
        <Modal title="Перевірка пристроїв" close={() => closeCheck(false)}>
          <DeviceCheck {...{ devices, edit, inputs }} confirm={() => closeCheck(true)} />
        </Modal>
      ) : (
        dialog && (
          <Modal
            close={() => show('')}
            title={
              dialog === 'edit'
                ? '№' + seat + ' · ' + (current?.name || '')
                : dialog === 'help'
                  ? 'Підказки'
                  : dialog === 'role'
                    ? 'Ваша роль'
                    : 'Налаштування'
            }
          >
            {dialog === 'edit' ? (
              <Edit key={seat} {...{ v, seat, act }} close={() => show('')} />
            ) : dialog === 'help' ? (
              host ? (
                <>
                  <p>
                    Натисніть картку, щоб змінити роль, фоли або статус. Почніть, коли за столом буде
                    достатньо гравців для роздачі.
                  </p>
                  <p>
                    Space — таймер · N — далі · Ctrl + Z / Y — скасувати / повторити · 1–9, 0 та Alt +
                    1–5 — місця 1–15. Під час голосування виберіть спочатку автора голосу.
                  </p>
                </>
              ) : (
                <p>
                  Позначте підозрювану роль маленькою іконкою на картці. Повторне натискання знімає
                  приватну позначку. Кнопка «🎭 Роль» показує всім вашу заяву, навіть якщо ви блефуєте.
                </p>
              )
            ) : dialog === 'role' ? (
              <>
                <Art seat={v.me} role={me?.role} theme={settings.theme} />
                <h2>{me?.role && roles[me.role]}</h2>
                {v.intel.map((x) => (
                  <p key={x}>{x}</p>
                ))}
              </>
            ) : (
              <>
                {host && (
                  <section className="game-links">
                    <h3>Посилання на гру</h3>
                    {links.map(([name, link]) => (
                      <div key={name} className="row between">
                        <a href={link} target="_blank" rel="noreferrer">
                          {name}
                        </a>
                        <button
                          title={'Скопіювати · ' + name}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(link)
                              copied(name)
                            } catch {
                              window.prompt('Скопіюйте посилання', link)
                            }
                          }}
                        >
                          {copyText === name ? <Check /> : <Copy />}
                        </button>
                      </div>
                    ))}
                    <small>Гостям надсилайте лише перше посилання. Пульт і OBS приватні.</small>
                  </section>
                )}
                <h3>Звук</h3>
                <small>
                  Мій мікрофон змінює гучність для інших. Решта повзунків змінює лише те, що чую я.
                </small>
                {sound}
                <div className="row wrapline device-actions">
                  <button onClick={checkDevices}>
                    <AudioLines />
                    Перевірка пристроїв
                  </button>
                  <button
                    onClick={() => {
                      retry()
                      show('')
                    }}
                  >
                    Перепідключити медіа
                  </button>
                </div>
                <p>Відео · {v.codec.toUpperCase()}</p>
                {host && (
                  <div className="editor">
                    <label>
                      Нічні рішення
                      <select
                        value={settings.nightMode}
                        onChange={(e) => act('nightMode', { value: e.target.value })}
                      >
                        {Object.entries(modes).map(([k, title]) => (
                          <option key={k} value={k}>
                            {title}
                          </option>
                        ))}
                      </select>
                      <small>
                        Якщо гравець утратив зв’язок, ведучий може внести узгоджену дію в ручному режимі.
                      </small>
                    </label>
                    <label>
                      Стрімер в OBS після вибуття
                      <select
                        value={v.streamer || 0}
                        onChange={(e) => act('streamer', { seat: +e.target.value || undefined })}
                      >
                        <option value={0}>Немає</option>
                        {v.players
                          .filter((p) => p.seat && p.status !== 'ELIMINATED_DISCONNECT')
                          .map((p) => (
                            <option key={p.seat} value={p.seat}>
                              №{p.seat} · {p.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button onClick={() => normalize(!balance)}>
                      {balance && <Check />} Вирівняти гучність усіх
                    </button>
                    {(['compat', 'spoilers', 'effects'] as const).map((k, i) => (
                      <button key={k} onClick={() => act(k)}>
                        {settings[k] && <Check />}
                        {['Лише H.264', 'Показувати ролі в OBS', 'Анімації вибуття'][i]}
                      </button>
                    ))}
                    {v.phase !== 'LOBBY' && (
                      <select
                        defaultValue=""
                        aria-label="Визначити переможця"
                        onChange={(e) => {
                          if (e.target.value) act('winner', { value: e.target.value })
                          show('')
                        }}
                      >
                        <option value="">Визначити переможця…</option>
                        {['Перемога міста', 'Перемога мафії', 'Перемога маніяка', 'Нічия'].map((w) => (
                          <option key={w}>{w}</option>
                        ))}
                      </select>
                    )}
                    <a href="/setup">Повернутися до майстра</a>
                  </div>
                )}
              </>
            )}
          </Modal>
        )
      )}
    </div>
  )
}
