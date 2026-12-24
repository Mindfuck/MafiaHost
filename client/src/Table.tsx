import { tr, gameText, sceneLink } from './i18n'
import { Club, useLite } from './Noir'
import { Select } from './Select'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { io, type Socket } from 'socket.io-client'
import {
  Check,
  Drama,
  Vote,
  MessagesSquare,
  Headset,
  LogOut,
  CircleHelp,
  Info,
  Music,
  Activity,
  NotebookPen,
  ScrollText,
  Radio,
  ChartColumn,
  Trophy,
  Users,
  RefreshCw,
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
  canWithdraw,
  nominationTaken,
  nominationRequired,
  tieChoices,
  voteDuration,
  canBuzz,
  inDiscussion,
  passLabel,
  speakingOrder,
  stepId,
  nightTurns,
  canReact,
  introductions,
  phaseLabel,
  reactionDuration,
  canSetImmunity,
  sunriseMs,
  floorControl,
  nights,
  modes,
  phases,
  onAirRoles,
  type ReactionData,
  mediaSeat,
  roles,
  statuses,
  type Act,
  canAnnotate,
  type User,
  type View,
} from '../../shared/model'
import { BroadcastViewport, SceneSettings, SeasonTrim } from './Scene'
import { rules } from './rules'
import { BallotHistory, LiveVotes } from './Ballots'
import { Composition, SwapRoles, Announcement, HostInspection, Finale } from './GameUI'
import { useOutputDevice } from './output'
import { useKeepAwake } from './connection'
import { Brand, Language, Modal } from './main'
import { IssuesLink } from './IssuesLink'
import { Claims, Notebook, Restore } from './Extras'
import { Handbook, descriptions } from './Insignia'
import { Art, Grid, DealReveal } from './Grid'
import { BroadcastStats, Summary, MvpBallot, MvpAnnouncement } from './Recap'
import { capabilities, participant, useMedia, Voice } from './media'
import { DeviceCheck, useInputs, baseFrame, type Devices } from './Devices'
import { defaultLevels, unlock, useSound } from './sound'
import { percentTrack } from './percentTrack'
import { HostAccess, RotateGuests } from './HostAccess'

const names = {
  LOBBY: 'Роздати ролі автоматично',
  DEAL: 'Підтвердити роздачу · Перша ніч',
  DUEL: 'Перейти до рішення',
  DAWN: 'Почати день',
  GAME_OVER: 'Фінал',
}
const targetLabel = (v: View, n: number | undefined) =>
  n === 0 ? tr(passLabel(v.phase)) : n ? '№' + n : '…'
const stepNames = {
  propose: 'Пропозиція',
  accept: 'Підтверджено',
  cancel: 'Відхилено',
  pick: 'Вибір',
  clear: 'Скинуто',
}
function NightTrace({ v }: { v: View }) {
  const step = v.nightSteps?.at(-1)
  if (!step || v.turnDone || !nightTurns.includes(v.phase)) return null
  return (
    <div className="night-trace" data-private aria-label={tr('Перебіг ходу')}>
      <span>
        {tr(stepNames[step.kind])} · №{step.actor}
        {step.target !== undefined && ' → ' + targetLabel(v, step.target)}
      </span>
    </div>
  )
}

// Reserve the control area once per turn. A warning, a new proposal, or a
// wrapped button must not reflow the camera wall. Re-measure on real resizes.
function useCommands(phase?: string, speaker?: number, meeting?: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return
    const content = panel.firstElementChild as HTMLElement
    const table = panel.parentElement!
    let width = 0,
      height = 0
    function measure() {
      // Ignore the observer's initial callback. A proposal can arrive between
      // mounting a turn and the first paint, without a viewport resize.
      if (!panel || (width === table.clientWidth && height === table.clientHeight)) return
      width = table.clientWidth
      height = table.clientHeight
      panel.style.height = Math.max(32, Math.ceil(content.getBoundingClientRect().height)) + 'px'
      panel.scrollTop = panel.scrollHeight
    }
    measure()
    const ob = new ResizeObserver(measure)
    ob.observe(table)
    const keepEnd = new ResizeObserver(() => {
      panel.scrollTop = panel.scrollHeight
    })
    keepEnd.observe(content)
    return () => {
      ob.disconnect()
      keepEnd.disconnect()
    }
  }, [phase, speaker, meeting])
  return ref
}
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
  if (v.phase === 'RESULTS' && host && v.outcome?.decide) {
    return (
      <div className="row wrapline options">
        <strong>{tr('Виключити')}</strong>
        {tieChoices(v).map((n) => (
          <button
            key={n}
            className={v.outcome?.selected === n ? 'chosen' : ''}
            aria-pressed={v.outcome?.selected === n}
            onClick={() => act('tieBreak', { target: n })}
          >
            {n}
          </button>
        ))}
      </div>
    )
  }
  if (v.meeting || v.turnDone || v.phase === 'CHECK') return null
  if (day && v.voteQueue && !host && v.votes[v.me])
    return (
      <small className="vote-locked">
        {tr('Ваш голос за №')}
        {v.votes[v.me]}
        {tr(' зараховано')}
      </small>
    )
  const mode = day ? v.settings.dayMode : v.settings.nightMode
  const nomination =
    (host && v.phase === 'SPEECH') ||
    (!!me && alive(me) && !host && (v.phase === 'DAY' || (v.phase === 'SPEECH' && v.speaker === v.me)))
  if (!nomination && (!v.actors.length || (!host && !v.actors.includes(v.me)))) return null
  if (host && !nomination && !day && !v.targetsByActor) return null
  const label = (n: number | undefined) => targetLabel(v, n)
  const proposed = v.pending[v.me]
  const pending = nomination ? undefined : v.pending[actor]
  const selection = nomination ? v.nominated : (pending ?? v.actions[actor])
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
  if (!nomination && !host && (mode !== 'AUTO' || proposed !== undefined))
    return (
      <>
        {showAgreement && overview}
        {proposed !== undefined ? (
          <div className="row wrapline proposal" data-private>
            {tr('Ведучий пропонує · ')}
            {label(proposed)}
            <button onClick={() => act('accept', { target: proposed })}>{tr('Підтвердити')}</button>
            <button onClick={() => act('cancel', { target: proposed })}>{tr('Скасувати')}</button>
          </div>
        ) : (
          <small data-private>
            {v.actions[v.me] !== undefined
              ? tr('Обрано · ') + label(v.actions[v.me])
              : tr('Очікуйте на ведучого')}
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
      {nomination && (
        <small className="nomination-guide">
          {tr('Натисніть номер або картку.')}{' '}
          {v.nominated
            ? tr('Вибір №') + v.nominated + tr(' можна змінити до підтвердження ведучим.')
            : tr('Можна виставити одного гравця.')}
        </small>
      )}
      <div className="row wrapline options" data-private={(!nomination && !day) || undefined}>
        <strong>
          {nomination
            ? tr('Виставити')
            : day
              ? tr('Голосувати')
              : host
                ? tr('Запропонувати')
                : tr('Ціль')}
        </strong>
        {host && !nomination && (
          <Select aria-label={tr('Хто діє')} value={actor} onChange={(e) => select(+e.target.value)}>
            {v.actors.map((n) => (
              <option key={n} value={n}>
                №{n} → {v.pending[n] !== undefined ? '? ' + label(v.pending[n]) : label(v.actions[n])}
              </option>
            ))}
          </Select>
        )}

        {targets.map((n) => (
          <button
            key={n}
            aria-disabled={(nomination && nominationTaken(v, n)) || undefined}
            title={
              nomination && nominationTaken(v, n) ? '№' + n + tr(' уже виставляли сьогодні') : undefined
            }
            aria-pressed={selection === n}
            className={selection !== n ? '' : pending !== undefined ? 'pending-choice' : 'chosen'}
            onClick={() =>
              nomination ? act('nominate', { target: n }) : act('pick', { seat: actor, target: n })
            }
          >
            {n || tr(passLabel(v.phase))}
          </button>
        ))}
        {nomination && !!v.nominated && !nominationRequired(v, v.settings) && (
          <button className="cancel-nomination" onClick={() => act('passNomination')}>
            <X />
            {tr(' Скасувати виставлення')}
          </button>
        )}
        {host && !nomination && v.pending[actor] !== undefined && (
          <button
            className="confirm-pick"
            data-private
            onClick={() => act('accept', { seat: actor, target: v.pending[actor] })}
          >
            <Check />
            {tr(' Підтвердити за №')}
            {actor} · {label(v.pending[actor])}
          </button>
        )}
        {host && !nomination && !(v.voteQueue && v.votes[actor]) && (
          <button title={tr('Прибрати вибір')} onClick={() => act('clear', { seat: actor })}>
            <X />
          </button>
        )}
      </div>
    </>
  )
}

function needsConfirmation(v: View) {
  return (
    !v.turnDone &&
    !v.meeting &&
    (v.phase === 'SPEECH' || (nightTurns.includes(v.phase) && v.actors.length > 0))
  )
}
const nightNames: Partial<Record<View['phase'], string>> = {
  ESCORT: 'спокусниці',
  MAFIA: 'мафії',
  DON: 'дона',
  SHERIFF: 'шерифа',
  DOCTOR: 'лікаря',
  MANIAC: 'маніяка',
}
function nextLabel(v: View) {
  if (v.phase === 'DAY' || v.phase === 'BUZZ') {
    const first = speakingOrder(v)[0]
    return first ? tr('Надати слово гравцю №') + first : tr('Немає активних гравців')
  }
  if (needsConfirmation(v)) {
    if (v.phase !== 'SPEECH') return tr('Підтвердити вибір і завершити хід')
    return v.nominated
      ? tr('Підтвердити виставлення №') + v.nominated
      : tr('Підтвердити без виставлення')
  }
  if (v.phase === 'BEFORE_DEFENSE')
    return v.nominees.length > 1
      ? tr('Самозахист гравця №') + v.nominees[0]
      : v.nominees.length
        ? tr('До виключення №') + v.nominees[0]
        : tr('Почати ніч')
  if (v.phase === 'DECIDE') {
    if (!v.nominees.length) return tr('Почати ніч')
    if (v.nominees.length === 1) return tr('До виключення №') + v.nominees[0]
    return (
      (v.duel.length ? tr('Переголосувати') : tr('Почати голосування')) +
      (v.settings.sequential ? tr(' · по ') : ' · ') +
      voteDuration(v.settings) +
      tr(' с')
    )
  }
  if (v.phase === 'RESULTS' && v.outcome?.decide)
    return tieChoices(v).length
      ? v.outcome.selected
        ? tr('Підтвердити вибір №') + v.outcome.selected
        : tr('Оберіть гравця')
      : tr('Ніхто не вибуває')
  const queued = v.queue?.filter((n) => v.players.some((p) => p.seat === n && alive(p))) ?? []
  if (v.phase === 'RESULTS' && queued.length) return tr('Прощальна промова №') + queued[0]
  if (v.phase === 'FAREWELL') {
    const next = queued.find((n) => n !== v.speaker)
    return tr('Виключити №') + v.speaker + (next ? tr(' · Прощальна промова №') + next : '')
  }
  if (v.phase === 'RESULTS')
    return v.winning
      ? tr('Завершити гру')
      : v.outcome?.tie && v.duel.length > 1
        ? tr('Почати перестрілку')
        : tr('Почати ніч')
  if (v.phase === 'NIGHT_START' && v.intro && v.nextNight !== 'WAKE') return tr('Почати знайомство')
  if (v.meeting)
    return v.nextNight
      ? tr('Далі → ') + tr(introductions[v.nextNight]!)
      : v.settings.peaceful
        ? tr('Почати день')
        : tr('Почати нічні ходи')
  if (v.phase === 'EXCLUSION') {
    const n = v.nominees[0]
    if (!n) return tr('Почати ніч')
    return v.players.find((p) => p.seat === n)?.immune
      ? tr('Зберегти №') + n + tr(' · Імунітет')
      : tr('Підтвердити рішення щодо №') + n
  }
  const another = queued.find((n) => n !== v.speaker)
  if (v.phase === 'SPEECH' || v.phase === 'DEFENSE') {
    if (another)
      return (v.phase === 'DEFENSE' ? tr('Самозахист гравця №') : tr('Надати слово гравцю №')) + another
    if (v.phase === 'SPEECH') return tr('Завершити промови')
    if (!v.nominees.length) return tr('Почати ніч')
    return v.nominees.length === 1 ? tr('До виключення №') + v.nominees[0] : tr('Перейти до рішення')
  }
  if (v.phase === 'WAKE') return tr('Розбудити місто')
  if (v.nextNight === 'DOCTOR_CHECK') return tr('Перейти до пошуку маніяка')
  if (v.nextNight === 'WAKE') return tr('Завершити ніч')
  if (nights.includes(v.phase))
    return v.nextNight ? tr('Перейти до ходу ') + tr(nightNames[v.nextNight]!) : tr('Завершити ніч')
  return tr(names[v.phase as keyof typeof names]) || tr('Наступна фаза')
}

function Deal({ v, act }: { v: View; act: Act }) {
  const waiting = v.players.filter((p) => p.seat && !p.role)
  const [selected, choose] = useState(0)
  const current = waiting.find((p) => p.seat === selected) ?? waiting[0]
  if (!current)
    return v.draft?.length ? (
      <div className="row wrapline dealing">
        <small>
          {tr('Карти ще приховані. Перетягніть карту або відкрийте меню гравця для обміну.')}
        </small>
        <button onClick={() => act('reshuffle')}>{tr('Перемішати')}</button>
      </div>
    ) : null
  return (
    <div className="row wrapline dealing" data-private>
      <Select
        aria-label={tr('Кому роздати')}
        value={current.seat}
        onChange={(e) => choose(+e.target.value)}
      >
        {waiting.map((p) => (
          <option key={p.seat} value={p.seat}>
            №{p.seat} · {p.name}
          </option>
        ))}
      </Select>
      <Select
        aria-label={tr('Видати роль')}
        value=""
        onChange={(e) => {
          if (e.target.value) act('give', { seat: current.seat, value: e.target.value })
        }}
      >
        <option value="">{tr('Оберіть роль…')}</option>
        {v.dealOptions?.map((r) => (
          <option key={r} value={r}>
            {tr(roles[r])}
          </option>
        ))}
      </Select>
      <button onClick={() => act('give', { seat: current.seat })}>{tr('Випадкова карта')}</button>
      <button onClick={() => act('dealRest')}>
        {tr('Роздати решту · ')}
        {waiting.length}
      </button>
    </div>
  )
}

function Edit({
  v,
  seat,
  act,
  close,
  invite,
}: {
  v: View
  seat: number
  act: Act
  close: () => void
  invite: () => void
}) {
  const [level, adjust] = useState<number>()
  const after = useRef<number>(0)
  const [confirming, confirm] = useState(false)
  const [lock, setLock] = useState(false)
  const p = v.players.find((p) => p.seat === seat)
  if (!p) return <p>{tr('Місце вільне')}</p>
  if (v.kicked?.includes(seat))
    return (
      <p>
        {p.status === 'LEFT' ? tr('Гравець вийшов самостійно.') : tr('Гравця виключено.')}
        {tr(' Доступ до кімнати відкликано.')}
      </p>
    )
  if (confirming)
    return (
      <div className="editor">
        <strong>
          {tr('Виключити гравця «')}
          {p.name}
          {tr('» з кімнати?')}
        </strong>
        <small>
          {tr('З’єднання буде розірвано. Повернути доступ через скасування ходу неможливо.')}
          {v.phase === 'LOBBY'
            ? tr(' Місце звільниться.')
            : v.phase === 'DEAL'
              ? tr(' Роздачу буде скасовано, усі інші повернуться в лобі.')
              : tr(' Гравець вибуде без заміни.')}
        </small>
        {v.phase === 'LOBBY' && !v.locked && (
          <>
            <label className="row">
              <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
              {tr('Також закрити лобі')}
            </label>
            {!lock && (
              <small>
                {tr('Поки лобі відкрите, гравець зможе зайти знову за гостьовим посиланням.')}
              </small>
            )}
          </>
        )}
        <div className="row wrapline">
          <button onClick={() => confirm(false)}>{tr('Назад')}</button>
          <button
            className="primary"
            onClick={() => {
              act('remove', { seat, value: lock })
              close()
            }}
          >
            {tr('Виключити')}
          </button>
        </div>
      </div>
    )
  return (
    <div className="editor">
      {canWithdraw(v, seat) && (
        <button onClick={() => act('withdrawNomination', { seat })}>
          <X />
          {tr('Зняти підозру з №')}
          {seat}
        </button>
      )}
      <div className="row wrapline">
        <button
          aria-pressed={!!p.muted}
          className={p.muted ? 'chosen' : ''}
          onClick={() => act('muted', { seat, value: !p.muted })}
        >
          {p.muted ? <Mic /> : <MicOff />}
          {p.muted ? tr('Дозволити мікрофон') : tr('Вимкнути мікрофон')}
        </button>
        <button
          aria-pressed={!!p.hidden}
          className={p.hidden ? 'chosen' : ''}
          onClick={() => act('hidden', { seat, value: !p.hidden })}
        >
          {p.hidden ? <Video /> : <VideoOff />}
          {p.hidden ? tr('Дозволити камеру') : tr('Вимкнути камеру')}
        </button>
      </div>
      <label>
        {tr('Гучність гравця для всіх · ')}
        {level ?? p.level ?? 100}%
        <input
          type="range"
          step={5}
          {...percentTrack(level ?? p.level ?? 100)}
          onChange={(e) => {
            const value = +e.target.value
            adjust(value)
            clearTimeout(after.current)
            after.current = window.setTimeout(() => {
              act('level', { seat, value })
              adjust(undefined)
            }, 130)
          }}
        />
      </label>
      {v.phase === 'LOBBY' && (
        <label>
          {tr('Номер за столом')}
          <Select
            value={p.seat}
            onChange={(e) => {
              act('swap', { seat, target: +e.target.value })
              close()
            }}
          >
            {Array.from({ length: v.settings.seats }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                №{n} · {v.players.find((p) => p.seat === n)?.name || tr('Вільно')}
              </option>
            ))}
          </Select>
          <small>{tr('Якщо місце зайняте, гравці поміняються номерами.')}</small>
        </label>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={v.streamer === seat}
          onChange={(e) => act('streamer', { seat: e.target.checked ? seat : undefined })}
        />
        {tr('Стрімер · залишити в OBS після вибуття')}
      </label>
      {canSetImmunity(v) && alive(p) && (
        <label className="row">
          <input
            type="checkbox"
            checked={!!p.immune}
            onChange={(e) => act('immune', { seat, value: e.target.checked })}
          />{' '}
          {tr('Імунітет від виключення до ночі')}
        </label>
      )}
      {v.phase === 'DEAL' && v.draft?.includes(seat) && <SwapRoles {...{ v, seat, act, close }} />}
      {v.restored && p.role && v.phase !== 'DEAL' && (
        <label>
          {tr('Роль')}
          <Select value={p.role} onChange={(e) => act('role', { seat, value: e.target.value })}>
            {Object.entries(roles).map(([k, r]) => (
              <option key={k} value={k}>
                {tr(r)}
              </option>
            ))}
          </Select>
        </label>
      )}
      {v.phase !== 'LOBBY' && v.phase !== 'DEAL' && (
        <>
          {' '}
          <label>
            {tr('Статус')}
            <Select value={p.status} onChange={(e) => act('status', { seat, value: e.target.value })}>
              {Object.entries(statuses)
                .filter(([k]) => k !== 'LEFT')
                .map(([k, r]) => (
                  <option key={k} value={k}>
                    {tr(r)}
                  </option>
                ))}
            </Select>
          </label>
          <div className="row">
            {tr('Фоли')}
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
      {v.phase === 'SPEECH' && v.turnDone && v.speaker !== seat && alive(p) && (
        <button
          onClick={() => {
            act('speaker', { seat })
            close()
          }}
        >
          {tr('Передати основну промову')}
        </button>
      )}
      {!p.online && (
        <>
          <button onClick={invite}>
            <Copy />
            {tr('Посилання для повернення №')}
            {seat}
          </button>
          <small>
            {tr(
              'Одноразове, діє 10 хвилин. Надішліть особисто цьому гравцю. Після входу попередній ключ місця втратить чинність.',
            )}
          </small>
        </>
      )}
      {!p.online && v.phase !== 'LOBBY' && (
        <button onClick={() => act('status', { seat, value: 'ELIMINATED_DISCONNECT' })}>
          {tr('Вилучити через дисконект')}
        </button>
      )}
      <button className="danger" onClick={() => confirm(true)}>
        <UserMinus />
        {tr('Виключити гравця')}
      </button>
    </div>
  )
}
// Admit only a fresh sunrise. A slow camera layout or a busy GPU must not
// consume the reading time before the report has even started animating.
function useMorning(v: View | undefined, now: number) {
  const at = v?.sunrise?.at
  const [report, setReport] = useState<{ at?: number; open: boolean }>({ open: false })
  if (at !== report.at) {
    setReport({ at, open: !!(v && at && v.serverTime - at < sunriseMs) })
  }
  const animated = v?.settings.effects && v.sunrise?.victims.length
  const age = v && at ? Math.max(now, v.serverTime) - at : Infinity
  // The longer ceiling is only a fallback for a cancelled CSS animation.
  const morning = report.open && age < (animated ? 30000 : sunriseMs)
  return { morning, reported: () => setReport({ at, open: false }) }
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
  return {
    seconds: timer?.end ? Math.max(0, Math.ceil((timer.end - time) / 1000)) : timer?.seconds || 0,
    now: time,
  }
}
export default function Table({ id, user }: { id: string; user: User }) {
  const host = user === 'host',
    obs = user === 'broadcast',
    key = 'seat-' + id
  const rescue = useRef(
    user === 'play' ? new URLSearchParams(location.hash.slice(1)).get('return') || '' : '',
  )
  const attempt = useRef('')
  const [diagnosis, explain] = useState('')
  const inactive = useRef(false)
  const lastName = useRef(''),
    logo = useRef('')
  const deviceKey = 'devices-' + user + '-' + id
  const [mix, mixer] = useState(false)
  const [owner, setOwner] = useState(false)
  const [handoff, setHandoff] = useState<'delegated' | 'revoked'>()
  const [departure, departed] = useState<'left' | 'kicked'>()
  const [snapshot, set] = useState<View>(),
    [ticket, grant] = useState(''),
    [ice, turn] = useState<RTCIceServer>(),
    [error, warn] = useState(''),
    [lost, status] = useState(false)
  const graphics = useLite(snapshot?.settings.effects, 'mafia-lite-' + user)
  const animate = !graphics.simplified
  const v = useMemo(
    () =>
      snapshot && snapshot.settings.effects !== animate
        ? { ...snapshot, settings: { ...snapshot.settings, effects: animate } }
        : snapshot,
    [snapshot, animate],
  )
  const commands = useCommands(v?.phase, v?.speaker, v?.meeting)
  // A join acknowledgement can save the token before the first state arrives.
  // Keep the preview tracks alive throughout that gap, even across renders.
  const [returning, setReturning] = useState(
    () => user === 'play' && !!(localStorage.getItem(key) || rescue.current),
  )
  const [layout, setLayout] = useState<View['settings']['cardLayout']>('wide')
  const [devices, edit] = useState<Devices>(() => {
      try {
        const stored = localStorage.getItem(deviceKey)
        if (stored) return JSON.parse(stored)
      } catch {}
      return { cam: true, mic: true, audio: '', video: '' }
    }),
    [dialog, show] = useState(host || returning ? 'devices' : ''),
    [actor, select] = useState(0),
    [seat, choose] = useState(0),
    [bubbles, pop] = useState<Record<number, ReactionData>>({}),
    [balance, normalize] = useState(false)
  const [guest, setGuest] = useState('')
  const socket = useRef<Socket>(null),
    obsLink = useRef('')
  const [volumes, setVolumes] = useState<Record<number, number>>({})
  const [claim, toggleClaim] = useState(false)
  const [summary, showSummary] = useState(false)
  const [copyText, copied] = useState('')
  const me = v?.players.find((p) => p.seat === v.me)
  const previousDevices = useRef<Devices>({ cam: false, mic: false, video: '', audio: '' })
  const prejoin = user === 'play' && !v && !returning && !departure
  useEffect(() => {
    if (me && !alive(me)) toggleClaim(false)
  }, [me?.status])
  useEffect(() => {
    if (dialog === 'mvp' && !v?.mvpBallot) show('')
  }, [dialog, v?.mvpBallot])
  const checking = dialog === 'devices'
  useKeepAwake(!!v && !obs)
  const outputError = useOutputDevice(devices.output || '', () =>
    edit((old) => ({ ...old, output: '' })),
  )
  const inputs = useInputs(
    devices,
    !obs && (!!v || prejoin),
    prejoin || checking || !!v?.publishing?.mic,
    prejoin || checking || !!v?.publishing?.camera,
  )
  useEffect(() => {
    toggleClaim(false)
    pop({})
    if (v?.phase === 'GAME_OVER')
      show((old) => (['edit', 'role', 'guide', 'ballots', 'notes'].includes(old) ? '' : old))
    showSummary(false)
  }, [v?.phase])
  useEffect(() => {
    if (!ticket || checking || obs) return
    try {
      localStorage.setItem(deviceKey, JSON.stringify(devices))
    } catch {}
    const handle = setTimeout(
      () => socket.current?.volatile.emit('frame', devices.frame ?? baseFrame),
      160,
    )
    return () => clearTimeout(handle)
  }, [ticket, checking, obs, devices])
  useEffect(() => {
    if (dialog === 'notes' && (!v || !canAnnotate(v))) show('')
    if (dialog === 'composition' && v?.phase !== 'LOBBY') show('')
    if (dialog === 'restore' && !v?.restore) show('')
  }, [v, dialog])
  const deviceError = inputs.video.error
    ? tr('Камера · ') + inputs.video.error
    : inputs.audio.error
      ? tr('Мікрофон · ') + inputs.audio.error
      : ''
  const { room, msg, retry, resume, receipt, reduced } = useMedia(
    v,
    checking ? undefined : inputs.video.track,
    checking ? undefined : inputs.audio.track,
    socket.current,
    ticket,
    ice,
    volumes[me?.mediaSeat ?? me?.seat ?? 0] ?? 100,
  )
  const blocked = room?.canPlaybackAudio === false || room?.canPlaybackVideo === false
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
  const { seconds, now } = useClock(v),
    { levels, volume } = useSound(v, seconds, !!participant(room, 0)?.isSpeaking)
  const { morning, reported } = useMorning(v, now)
  const who = host ? (v?.actors.includes(actor) ? actor : v?.actors[0] || 0) : v?.me || 0
  const act: Act = (type, extra) => {
    if (socket.current?.connected && ticket) {
      if (type === 'nominate' && v && extra?.target && nominationTaken(v, extra.target)) {
        warn('№' + extra.target + tr(' уже виставляли сьогодні. Оберіть іншого гравця.'))
        return
      }
      if (type === 'undo' || type === 'redo') {
        const targets = v?.historyWithdrawals?.[type]
        if (targets?.length) {
          if (
            !window.confirm(
              tr('Цей крок також зніме підозру з №') +
                targets.join(', №') +
                tr('. Підтвердити зміну ходу?'),
            )
          )
            return
          extra = { ...extra, targets }
        }
      }
      if (type === 'withdrawNomination' && extra?.seat) {
        if (
          !window.confirm(
            tr('Зняти підозру з №') +
              extra.seat +
              tr('? Підозру буде скасовано. Під час промов цього гравця можна виставити повторно.'),
          )
        )
          return
        show('')
        extra = { ...extra, value: true }
      }
      const approval =
        host &&
        v &&
        [
          'next',
          'speaker',
          'confirmTurn',
          'buzz',
          'resultsVisible',
          'nominate',
          'passNomination',
          'pick',
          'accept',
          'clear',
        ].includes(type)
          ? {
              step: stepId(v),
              ...(type === 'confirmTurn'
                ? {
                    target: (v.phase === 'SPEECH' ? v.nominated : v.actions[v.actors[0]]) ?? 0,
                    value: v.speaker,
                  }
                : {}),
            }
          : {}
      socket.current.emit('act', { type, ...extra, ...approval })
    } else warn(tr('Немає зв’язку. Після відновлення повторіть дію.'))
  }
  function clearGame(resetAt?: number) {
    show('')
    showSummary(false)
    mixer(false)
    copied('')
    select(0)
    choose(0)
    pop({})
    setVolumes({})
    toggleClaim(false)
    explain('')
    warn('')
    if (user !== 'play') return
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('role-notes-' + id + '-') || k.startsWith('notebook-' + id + '-'))
        localStorage.removeItem(k)
    }
    if (resetAt) localStorage.setItem('reset-' + id, String(resetAt))
  }
  function join(name = '') {
    inactive.current = false
    if (name) {
      lastName.current = name
      if (!attempt.current)
        attempt.current = Array.from(crypto.getRandomValues(new Uint8Array(24)), (v) =>
          v.toString(16).padStart(2, '0'),
        ).join('')
      show('')
      unlock()
    }
    const sock =
      socket.current ??
      io({ transports: ['websocket'], autoConnect: false, reconnectionDelayMax: 6000, timeout: 10000 })
    socket.current = sock
    sock.removeAllListeners()
    const start = async () => {
      const token = user === 'play' ? localStorage.getItem(key) || '' : location.hash.slice(1)
      const connection = sock.id
      const codecs = await Promise.race([
        capabilities(),
        new Promise<string[]>((res) => setTimeout(() => res(['h264']), 1500)),
      ])
      if (connection !== sock.id || !sock.connected) return
      sock.timeout(10000).emit(
        'join',
        {
          id,
          user,
          token,
          name: lastName.current,
          codecs,
          invite:
            user === 'play'
              ? new URLSearchParams(location.hash.slice(1)).get('invite') || undefined
              : undefined,
          rescue: rescue.current || undefined,
          attempt: (!token && attempt.current) || undefined,
        },
        (
          err: Error | null,
          res: {
            error?: string
            ticket: string
            resetAt?: number
            token: string
            ice?: RTCIceServer
            obsPath?: string
            owner?: boolean
            canReclaim?: boolean
            logo?: string
            guestUrl: string
          },
        ) => {
          if (sock.id !== connection) return
          if (err) {
            status(true)
            if (!inactive.current) sock.disconnect().connect()
            return
          }
          if (res.error) {
            if (res.canReclaim) setHandoff('delegated')
            inactive.current = true
            sock.disconnect()
            if (user === 'play') {
              if (res.error === 'Збережене місце недійсне') {
                localStorage.removeItem(key)
                clearGame()
              }
              setReturning(false)
              set(undefined)
              rescue.current = ''
              attempt.current = ''
            }
            warn(tr(res.error))
            return
          }
          if (user === 'play') {
            // An offline or previously removed guest may have missed freshLobby.
            if (res.resetAt && localStorage.getItem('reset-' + id) !== String(res.resetAt))
              clearGame(res.resetAt)
            localStorage.setItem(key, res.token)
            if (location.hash) history.replaceState(null, '', location.pathname)
            rescue.current = ''
            attempt.current = ''
          }
          setOwner(!!res.owner)
          setHandoff(undefined)
          if (res.obsPath) obsLink.current = new URL(res.obsPath, location.href).href
          logo.current = res.logo || ''
          if (res.guestUrl) setGuest(new URL(res.guestUrl, location.href).href)
          turn(res.ice)
          grant(res.ticket)
          warn('')
          status(false)
        },
      )
    }
    function endSeat(reason: 'left' | 'kicked') {
      inactive.current = true
      localStorage.removeItem(key)
      clearGame()
      departed(reason)
      edit({ cam: false, mic: false, audio: '', video: '' })
      grant('')
      set(undefined)
      sock.disconnect()
    }
    sock
      .on('connect', start)
      .on('connect_error', () => {
        status(true)
      })
      .on('freshLobby', (resetAt: number) => {
        clearGame(resetAt)
      })
      .on('guestLink', (link: string, saved: boolean) => {
        setGuest(new URL(link, location.href).href)
        copied('')
        warn(
          saved
            ? tr('Посилання замінено. Скопіюйте нове запрошення для гостей.')
            : tr('Зміни не збережено на диск. Перевірте права запису.'),
        )
      })
      .on('ownerLink', (key: string) => {
        history.replaceState(null, '', location.pathname + '#' + key)
      })
      .on('hostAccessEnded', (reason: 'delegated' | 'revoked') => {
        inactive.current = true
        setHandoff(reason)
        set(undefined)
        grant('')
        sock.disconnect()
      })
      .on('kicked', () => endSeat('kicked'))
      .on('left', () => endSeat('left'))
      .on('disconnect', (reason) => {
        status(true)
        grant('')
        if (reason === 'io server disconnect') {
          inactive.current = true
          set(undefined)
          warn(tr('Сеанс завершено або відкрито в іншій вкладці'))
        }
      })
      .on('state', (state: View) => {
        if (logo.current) state.settings.logo = logo.current
        set(state)
        if (user === 'play') setReturning(true)
      })
      .on('warning', (text: string) => warn(gameText(text)))
      .on('reaction', ({ seat, value, targets, privateTeam }) => {
        const reaction = { value, targets, privateTeam }
        pop((old) => ({ ...old, [seat]: reaction }))
        setTimeout(
          () =>
            pop((old) => {
              if (old[seat] !== reaction) return old
              const next = { ...old }
              delete next[seat]
              return next
            }),
          reactionDuration,
        )
      })
    if (sock.connected) void start()
    else sock.connect()
  }
  useEffect(() => {
    if (user !== 'play' || localStorage.getItem(key) || rescue.current) join()
    else {
      const sock = io({ transports: ['websocket'], reconnectionDelayMax: 6000, timeout: 10000 })
      socket.current = sock
      const invite = new URLSearchParams(location.hash.slice(1)).get('invite') || undefined
      sock.once('connect', () => sock.emit('previewLayout', { id, invite }, setLayout))
    }
    return () => {
      inactive.current = true
      socket.current?.disconnect()
    }
  }, [])
  const runningCheck = useRef(false)
  async function diagnose(manual = true) {
    if ((runningCheck.current && !manual) || (inactive.current && !manual)) return
    if (manual) {
      explain(tr('Перевіряємо кімнату та медіасервер…'))
      resume()
    }
    const sock = socket.current
    function reconnect() {
      if (!manual && inactive.current) return
      if (!navigator.onLine) {
        explain(tr('Пристрій без мережі. Перевірте Wi-Fi або кабель. Повернемося автоматично.'))
        return
      }
      explain(tr('Поновлюємо сеанс. Якщо сервер перезапустили, уточніть у ведучого адресу кімнати.'))
      sock?.disconnect()
      join()
    }
    if (!sock?.connected || !ticket) {
      if (manual) reconnect()
      return
    }
    runningCheck.current = true
    const session = sock.id
    try {
      const info = await sock.timeout(6500).emitWithAck('diagnose')
      if (sock.id !== session) return
      if (host && info.url) setGuest((old) => info.url + '/play/' + id + (old ? new URL(old).hash : ''))
      if (!info.live) {
        explain(tr('Медіасервер недоступний. Ведучому варто перевірити LiveKit у майстрі.'))
        return
      }
      if (manual) {
        if (inputs.audio.error) inputs.audio.retry()
        if (inputs.video.error) inputs.video.retry()
        retry()
        const ports = info.mediaPorts
        const path =
          room?.state === 'connected'
            ? ''
            : ports
              ? tr(' Перевірте дозвіл на локальну мережу, UDP ') +
                ports.udp +
                ', TCP ' +
                ports.tcp +
                tr(' та TURN.')
              : tr(' Попросіть ведучого перевірити доступ до медіасервера.')
        explain(tr('Кімната й LiveKit доступні. Перепідключаємо звук і відео…') + path)
      } else if (room?.state === 'connected') explain('')
    } catch {
      if (session === sock.id) reconnect()
    } finally {
      runningCheck.current = false
    }
  }
  const repair = useRef(diagnose)
  repair.current = diagnose
  useEffect(() => {
    if (!ticket) return
    const ping = () => {
      if (!document.hidden) void repair.current(false)
    }
    const timer = setInterval(ping, 30000)
    window.addEventListener('online', ping)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', ping)
    }
  }, [ticket])
  useEffect(() => {
    if (!diagnosis || lost || room?.state !== 'connected') return
    const id = setTimeout(() => explain(''), 6500)
    return () => clearTimeout(id)
  }, [diagnosis, room?.state, lost])
  function invite() {
    socket.current?.timeout(6000).emit('inviteSeat', seat, async (err: Error | null, path: string) => {
      if (err || !path) {
        warn(tr('Перевірте, чи місце ще відключене.'))
        return
      }
      const link = new URL(path, location.href).href
      try {
        await navigator.clipboard.writeText(link)
        window.alert(tr('Скопійовано. Передайте посилання лише гравцю №') + seat)
      } catch {
        window.prompt(tr('Особисте посилання №') + seat, link)
      }
    })
  }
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
      if (
        e.code === 'Space' &&
        !nights.includes(v!.phase) &&
        ![
          'WAKE',
          'EXCLUSION',
          'BEFORE_DEFENSE',
          'DECIDE',
          'RESULTS',
          'VOTE',
          'DEAL',
          'LOBBY',
          'GAME_OVER',
        ].includes(v!.phase)
      ) {
        e.preventDefault()
        act('timer')
      } else if (e.code === 'KeyN' && !v?.restore && v?.phase !== 'VOTE') act('next')
      else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        act(e.shiftKey ? 'redo' : 'undo')
      } else if (e.code === 'KeyY' && e.ctrlKey) act('redo')
      else if (e.key === '?') show('help')
      else if (/^\d$/.test(e.key)) {
        const target = Number(e.key) + (e.altKey ? 10 : 0) || 10
        if (who && v?.targetsByActor) act('pick', { seat: who, target })
        else if (v?.phase === 'SPEECH')
          v.turnDone ? act('speaker', { seat: target }) : act('nominate', { target })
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
    if (!error || !v?.id) return
    const t = setTimeout(() => warn(''), 4500)
    return () => clearTimeout(t)
  }, [error, v?.id])
  if (host && handoff)
    return (
      <div className="center">
        <Brand />
        {handoff === 'delegated' ? (
          <>
            <h2>{tr('Пульт передано іншому ведучому')}</h2>
            <HostAccess
              id={id}
              onReturn={(url) => {
                history.replaceState(null, '', url)
                location.reload()
              }}
              displaced
            />
          </>
        ) : (
          <>
            <h2>{tr('Власник сервера повернув пульт')}</h2>
            <small>{tr('Доступ відкликано. Для повторного входу потрібне нове посилання.')}</small>
          </>
        )}
      </div>
    )
  if (departure)
    return (
      <div className="center">
        <Brand />
        <h2>
          {departure === 'left' ? tr('Ви вийшли з кімнати') : tr('Ведучий виключив вас із кімнати')}
        </h2>
        <small>{tr('З’єднання розірвано. Камеру й мікрофон вимкнено.')}</small>
        {departure === 'left' && (
          <button onClick={() => location.reload()}>{tr('Повернутися до входу')}</button>
        )}
      </div>
    )
  if (!v && returning && !error)
    return (
      <div className="center">
        <Brand />
        {diagnosis || tr('Повертаємося до столу…')}
        <button onClick={() => void diagnose()}>{tr('Перевірити з’єднання')}</button>
        <button onClick={() => location.reload()}>{tr('Оновити сторінку')}</button>
      </div>
    )
  if (!v)
    return user === 'play' ? (
      <DeviceCheck
        guest
        layout={layout}
        {...{ devices, edit, inputs }}
        error={error || outputError}
        confirm={join}
      />
    ) : (
      <div className="center">
        <Brand />
        <p>{error || diagnosis || tr('Підключення…')}</p>
        {!obs && <button onClick={() => void diagnose()}>{tr('Перевірити з’єднання')}</button>}
      </div>
    )
  const settings = v.settings,
    night = nights.includes(v.phase) || v.phase === 'WAKE',
    final = v.phase === 'GAME_OVER',
    discussion = inDiscussion(v)
  const links = [[tr('Гості'), guest], ...(owner ? [['OBS', sceneLink(obsLink.current)]] : [])]
  const untimed =
    ['EXCLUSION', 'BEFORE_DEFENSE', 'DECIDE', 'RESULTS'].includes(v.phase) ||
    night ||
    v.phase === 'WAKE' ||
    v.phase === 'DEAL' ||
    v.phase === 'LOBBY'
  const first = !v.turnDone && nominationRequired(v, v.settings) && !v.nominated
  const prompt =
    v.phase === 'SPEECH' &&
    !v.turnDone &&
    !v.passed &&
    !v.nominated &&
    (v.reminder || (!!v.timer.end && seconds === 0))
  const sole = v.phase === 'EXCLUSION' && v.players.find((p) => p.seat === v.nominees[0])
  const sender = me?.seat === v.streamer && me && !alive(me) && me.status !== 'ELIMINATED_DISCONNECT'
  const current = v.players.find((p) => p.seat === seat)
  const time =
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  const round =
    v.phase === 'DEAL' || v.phase === 'LOBBY' || final
      ? ''
      : night
        ? tr('Ніч ') + (v.nightNumber || v.day)
        : tr('День ') + v.day
  const floorLabel = v.openFloor
    ? tr('Вільна розмова')
    : v.interjection
      ? tr('Слово надано №') + v.interjection
      : ''
  const restrict = ['VOTE', 'BEFORE_DEFENSE', 'DECIDE', 'RESULTS'].includes(v.phase)
    ? tr('Тиша за столом')
    : v.phase === 'DUEL'
      ? tr('Лише дуелянти')
      : tr('Лише промовець')
  const activePlayers = v.players.filter((p) => p.seat && (discussion || alive(p)))
  const myMic = !!inputs.audio.track && !!v.publishing?.mic && devices.mic
  const myCam = !!inputs.video.track
  const sound = (
    <div className="sound-mixer">
      {v.players.map((p) => {
        const n = mediaSeat(v, p.seat)
        return (
          <div className="row" key={n}>
            <label htmlFor={'volume-' + n}>
              {p.seat === v.me
                ? tr('Мій мікрофон')
                : p.seat
                  ? '№' + p.seat + ' · ' + p.name
                  : tr('Ведучий')}
            </label>
            <input
              id={'volume-' + n}
              type="range"
              {...percentTrack(volumes[n] ?? 100, 0, p.seat === v.me ? 150 : 100, 100)}
              onChange={(e) => setVolumes((old) => ({ ...old, [n]: +e.target.value }))}
            />
            <button onClick={() => setVolumes((old) => ({ ...old, [n]: (old[n] ?? 100) ? 0 : 100 }))}>
              {volumes[n] ?? 100}%
            </button>
          </div>
        )
      })}
      {(['sfx', 'music'] as const).map((k) => (
        <div key={k} className="row">
          <label htmlFor={'volume-' + k}>{k === 'sfx' ? tr('Ефекти') : tr('Музика')}</label>
          <input
            id={'volume-' + k}
            type="range"
            {...percentTrack(levels[k])}
            onChange={(e) => volume(k, +e.target.value)}
          />
          <button onClick={() => volume(k, levels[k] ? 0 : defaultLevels[k])}>{levels[k]}%</button>
        </div>
      ))}
    </div>
  )
  const table = (
    <div
      data-bar={obs ? settings.obsBar : undefined}
      data-theme={settings.theme}
      data-lite={graphics.simplified || !settings.effects || undefined}
      data-club-night={night || undefined}
      className={'table ' + (obs ? 'obs ' : '') + (night ? 'night' : '')}
      style={{ '--accent': settings.accent } as CSSProperties}
    >
      <Club />
      {me?.role && (
        <div className="role-scene">
          <Art role={me.role} v={v} seat={me.seat} />
        </div>
      )}
      {v.players.map((p) => {
        if (!room || !p.mic || p.seat === v.me) return null
        // Seat numbers can change without a new LiveKit connection.
        const identity = String(mediaSeat(v, p.seat))
        if (identity === room.localParticipant.identity) return null
        const remote = room.remoteParticipants.get(identity)
        return (
          remote && (
            <Voice
              key={identity}
              p={remote}
              output={devices.output}
              balance={balance}
              volume={((p.level ?? 100) * (volumes[+identity] ?? 100)) / 100}
            />
          )
        )
      })}
      {obs && (
        <header className="air-header">
          <SeasonTrim theme={settings.theme} />
          {settings.logo ? (
            <img className="logo" src={settings.logo} />
          ) : (
            <Brand theme={settings.theme} />
          )}
          <div>
            {round && <b>{round}</b>}
            <strong>
              {final
                ? tr(v.winner ?? '')
                : night && !onAirRoles(v.phase, settings)
                  ? tr('Місто спить')
                  : v.phase === 'VOTE' && v.voteQueue?.length
                    ? tr('Голосуємо за №') + v.voteQueue[0]
                    : gameText(phaseLabel(v))}
            </strong>
            {floorControl(v.phase) && floorLabel && <small>{floorLabel}</small>}
          </div>
          <div>
            {!untimed && !final && <time>{time}</time>}
            <span>
              <Radio /> {lost ? tr('З’єднання…') : tr('В ефірі')}
            </span>
          </div>
        </header>
      )}
      {!obs && (
        <div className="row between bar">
          <SeasonTrim theme={settings.theme} />
          {settings.logo ? (
            <img className="logo" src={settings.logo} />
          ) : (
            <Brand theme={settings.theme} />
          )}
          <div className="row phase">
            {round && <b>{round}</b>}
            <strong>
              {v.phase === 'LOBBY' && v.locked ? tr('Лобі закрито') : gameText(phaseLabel(v))}
            </strong>
            {floorControl(v.phase) && floorLabel && <small>{floorLabel}</small>}
            {!final && !untimed && <time>{time}</time>}
          </div>
          <div className="row">
            {host && v.phase === 'LOBBY' && (
              <button
                title={v.locked ? tr('Відкрити лобі') : tr('Закрити лобі')}
                aria-pressed={!!v.locked}
                className={v.locked ? 'chosen' : ''}
                onClick={() => act('lock', { value: !v.locked })}
              >
                {v.locked ? <Lock /> : <LockOpen />}
                <span>{v.locked ? tr('Відкрити лобі') : tr('Закрити лобі')}</span>
              </button>
            )}
            {host && (
              <button
                title={tr('Запросити гостей')}
                onClick={async () => {
                  await navigator.clipboard.writeText(guest)
                  warn(tr('Посилання для гостей скопійовано'))
                }}
              >
                <Copy />
                <span>{tr('Запросити')}</span>
              </button>
            )}
            {(v.phase === 'VOTE' || !!v.ballots?.length) && (
              <button title={tr('Хто за кого голосував')} onClick={() => show('ballots')}>
                <Vote />
                <span>{tr('Голоси')}</span>
              </button>
            )}
            {me?.role && (
              <button
                className="role-badge"
                data-role={me.role}
                data-private
                onClick={() => show('role')}
              >
                <Art role={me.role} seat={me.seat} v={v} />
                {tr(roles[me.role])}
              </button>
            )}
            <IssuesLink compact />
            <button title={tr('Довідник ролей')} onClick={() => show('guide')}>
              <Info />
            </button>
            <button title={tr('Довідка')} onClick={() => show('help')}>
              <CircleHelp />
            </button>
            <button
              title={tr('Перевірити з’єднання')}
              aria-label={tr('Перевірити з’єднання')}
              onClick={() => void diagnose()}
            >
              <Activity />
            </button>
            {user === 'play' && (
              <button
                className="leave-room"
                title={tr('Вийти з кімнати')}
                aria-label={tr('Вийти з кімнати')}
                onClick={() => {
                  const warning =
                    v.phase === 'LOBBY'
                      ? tr('Ваше місце звільниться.')
                      : v.phase === 'DEAL'
                        ? tr('Роздачу буде скасовано, а ваше місце звільниться.')
                        : tr(
                            'Ваше місце залишиться з позначкою виходу. Повернутися в цю партію не вдасться.',
                          )
                  if (window.confirm(tr('Вийти з кімнати? ') + warning)) act('leave', { value: v.phase })
                }}
              >
                <LogOut />
              </button>
            )}
            <button title={tr('Налаштування')} onClick={() => show('settings')}>
              <Settings2 />
            </button>
          </div>
        </div>
      )}
      {final && !morning && <Finale v={v} act={act} />}
      {final && <MvpAnnouncement v={v} now={Math.max(now, v.serverTime)} />}
      {obs && <DealReveal v={v} now={now} />}
      {!(obs && v.meeting && v.settings.obsNight) && (
        <Announcement v={v} morning={morning} reported={reported} now={Math.max(now, v.serverTime)} />
      )}
      {sole && !obs && (
        <div className="verdict" role="status">
          №{sole.seat} ·{' '}
          {sole.immune
            ? tr('Імунітет. Гравець залишається за столом.')
            : tr('Єдиний підозрюваний отримає прощальну промову.')}
        </div>
      )}

      <LiveVotes
        key={[v.phase, v.speaker, v.outcome?.ballot, v.outcome?.message].join('/')}
        v={v}
        seconds={seconds}
        act={act}
      />
      {obs && final && v.obsStats && !morning && <BroadcastStats v={v} />}
      {discussion && !obs && summary ? (
        <Summary v={v} />
      ) : (
        <Grid
          key={v.resetAt}
          lite={graphics.simplified}
          {...{ v, room, bubbles, act, who }}
          toggle={(type, seat, value) => act(type, { seat, value })}
          choose={(n) => {
            choose(n)
            show('edit')
          }}
        />
      )}
      {!obs && (
        <>
          <div className="commands" ref={commands}>
            <div className="command-content">
              {final && !discussion && !host && (
                <small>{tr('Гру завершено. Ведучий відкриє обговорення.')}</small>
              )}
              {discussion && (
                <div className="row between final-line">
                  <strong>{tr(v.winner ?? '')}</strong>
                  {v.mvp ? (
                    <strong className="mvp-winner" data-private>
                      <Trophy /> MVP · №{v.mvp} · {v.players.find((p) => p.seat === v.mvp)?.name}
                    </strong>
                  ) : (
                    v.mvpBallot && (
                      <button
                        className="vote-mvp"
                        onClick={() => show('mvp')}
                        aria-pressed={!!v.mvpBallot.voted}
                      >
                        <Trophy />
                        {v.mvpBallot.voted
                          ? 'MVP'
                          : v.mvpBallot.round > 1
                            ? tr('Переголосувати за MVP')
                            : tr('Голосувати за MVP')}{' '}
                        · {v.mvpBallot.cast}/{v.mvpBallot.total}
                      </button>
                    )
                  )}
                  {host && (
                    <button
                      className="obs-stats-toggle"
                      aria-pressed={!!v.obsStats}
                      title={tr('Статистика на екрані OBS')}
                      onClick={() => act('obsStats', { value: !v.obsStats })}
                    >
                      <ChartColumn />
                      <span>
                        {v.obsStats ? tr('Сховати статистику в OBS') : tr('Показати статистику в OBS')}
                      </span>
                    </button>
                  )}
                  {host && (
                    <button className="primary" onClick={() => show('newGame')}>
                      <RotateCcw />
                      {tr('Нова гра')}
                    </button>
                  )}
                  <button onClick={() => showSummary(!summary)}>
                    {summary ? tr('Показати стіл') : tr('Підсумки гри')}
                  </button>
                </div>
              )}
              {host && v.phase === 'DEAL' && <Deal v={v} act={act} />}
              {v.phase === 'DEAL' && !host && !me?.role && (
                <small>{tr('Ведучий готує карти. Вашу ввімкнену камеру бачить ведучий.')}</small>
              )}
              {v.phase === 'DEAL' && me?.role && (
                <small>{tr('Вашу ввімкнену камеру бачить ведучий.')}</small>
              )}
              {v.phase === 'DEAL' && me?.role && (
                <div className="deal">
                  <Art seat={me.seat} role={me.role} v={v} />
                  <h2>{tr(roles[me.role])}</h2>
                </div>
              )}
              {reduced && (
                <small role="status">
                  {tr('Для стабільного зв’язку якість відео тимчасово знижено')}
                </small>
              )}
              {outputError && !checking && <small role="alert">{outputError}</small>}
              {v.saveError && (
                <small role="alert">
                  {tr('Партія не збереглася. Перевірте вільне місце й права запису до теки даних.')}
                </small>
              )}
              {inputs.failed && devices.deep && (
                <small>{tr('Замість DeepFilterNet3 працює обробка браузера.')}</small>
              )}
              {!checking &&
                (lost || error || msg || deviceError || v.mediaError || blocked || diagnosis) && (
                  <div className="row toast">
                    {lost
                      ? diagnosis || tr('Перепідключення… Перевірте мережу й адресу кімнати.')
                      : error ||
                        diagnosis ||
                        msg ||
                        deviceError ||
                        (v.mediaError
                          ? tr('Немає зв’язку з LiveKit')
                          : tr('Браузер призупинив відтворення'))}
                    {(msg || lost || v.mediaError) && (
                      <>
                        <button onClick={() => void diagnose()}>{tr('Відновити')}</button>
                        <button onClick={() => location.reload()}>{tr('Оновити сторінку')}</button>
                      </>
                    )}
                    {deviceError && <button onClick={checkDevices}>{tr('Перевірити')}</button>}
                    {blocked && <button onClick={resume}>{tr('Відтворити')}</button>}
                  </div>
                )}
              {!final && v.phase !== 'CHECK' && me?.seat !== 0 && v.intel.length > 0 && (
                <small data-private>{gameText(v.intel.at(-1)!)}</small>
              )}
              {me?.seat === v.streamer && (
                <small className="warn">
                  {tr(
                    'Ви стрімер. Ваші ввімкнені камера й мікрофон доступні в OBS у всіх фазах, навіть уночі та після вибуття.',
                  )}
                </small>
              )}
              {me && (!me.mic || me.hidden) && (
                <small className="warn" id="mic-restriction" role="status">
                  {(me.muted || me.hidden) && (
                    <>
                      {tr('Ведучий вимкнув')}{' '}
                      {[me.muted && tr('мікрофон'), me.hidden && tr('камеру')]
                        .filter(Boolean)
                        .join(tr(' і '))}
                      .{' '}
                    </>
                  )}
                  {!me.muted && !me.mic && tr('Мікрофон вимкнено за правилами гри. ')}
                  {!me.mic && v.publishing?.mic && tr('Кнопка мікрофона керує лише звуком в OBS. ')}
                  {me.hidden && v.publishing?.camera && tr('Ваша ввімкнена камера доступна в OBS.')}
                </small>
              )}
              {host && v.blockedActors.length > 0 && (
                <small className="warn" data-private>
                  {tr('Спокусниця заблокувала дію №')}
                  {v.blockedActors.join(', №')}.{!v.actors.length && tr(' Можна перейти далі.')}
                </small>
              )}
              {v.blocked && (
                <small className="warn" data-private>
                  {tr('Спокусниця заблокувала вашу дію цієї ночі.')}
                </small>
              )}
              {v.phase === 'BEFORE_DEFENSE' && (
                <div className="decision-list">
                  {v.nominees.length === 1
                    ? tr('Єдиний підозрюваний · №') +
                      v.nominees[0] +
                      tr(' · Без самозахисту й голосування')
                    : v.nominees.length
                      ? tr('Порядок самозахисту · №') + v.nominees.join(' → №')
                      : tr('Підозрюваних немає')}
                </div>
              )}
              {host && v.nightSummary && (
                <div className="decision-list" data-private>
                  {v.nightSummary.map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
              )}
              <HostInspection v={v} />
              {host && v.meeting && (
                <small className="meeting-guide">
                  {gameText(phaseLabel(v))} · {v.actors.map((n) => '№' + n).join(', ')}
                  {tr('. Без вибору цілі.')}
                </small>
              )}
              {host && !v.meeting && nightTurns.includes(v.phase) ? (
                <div className="turn-status">
                  <NightTrace v={v} />
                  {v.nextIssue && <small className="warn next-hint">{tr(v.nextIssue)}</small>}
                </div>
              ) : (
                host && v.nextIssue && <small className="warn next-hint">{tr(v.nextIssue)}</small>
              )}
              {host && !!v.reminder && !v.nominated && !v.passed && (
                <small className="warn">
                  {tr('Запит надіслано №')}
                  {v.speaker}.{' '}
                  {first
                    ? tr('Очікуємо на обов’язковий вибір.')
                    : tr('Можна дочекатися відповіді або перейти далі.')}
                </small>
              )}
              {host && v.passed && (
                <small>
                  №{v.speaker}
                  {tr(' нікого не виставляє.')}
                </small>
              )}
              {prompt && v.speaker === v.me && me && alive(me) && (
                <div className="nomination-reminder row wrapline" role="status">
                  <strong>
                    {first
                      ? tr('Перед завершенням промови виставте гравця.')
                      : tr('Бажаєте когось виставити перед передачею слова?')}
                  </strong>
                  {!first && (
                    <button onClick={() => act('passNomination')}>{tr('Не виставляти')}</button>
                  )}
                </div>
              )}
              {!prompt && first && v.me === v.speaker && (
                <small className="warn">{tr('Виставте іншого гравця на голосування.')}</small>
              )}
              <Choice v={v} act={act} actor={who} select={select} />
            </div>
          </div>
          <div className="row controls">
            <button
              title={tr('Мікрофон')}
              aria-pressed={myMic}
              className={myMic ? '' : 'off'}
              disabled={!v.publishing?.mic}
              aria-describedby={me && !me.mic ? 'mic-restriction' : undefined}
              onClick={() =>
                inputs.audio.error ? inputs.audio.retry() : edit({ ...devices, mic: !devices.mic })
              }
            >
              {myMic ? <Mic /> : <MicOff />}
            </button>
            <button
              title={tr('Камера')}
              aria-pressed={myCam}
              className={inputs.video.track ? '' : 'off'}
              disabled={!v.publishing?.camera && !(me?.hidden && alive(me))}
              onClick={() =>
                inputs.video.error ? inputs.video.retry() : edit({ ...devices, cam: !devices.cam })
              }
            >
              {myCam ? <Video /> : <VideoOff />}
            </button>
            <button
              title={tr('Перевірка пристроїв')}
              className="device-test"
              aria-label={tr('Перевірка пристроїв')}
              onClick={checkDevices}
            >
              <Headset />
            </button>
            {receipt && !sender && !final && (
              <small className="receipt" role="status">
                {receipt}
              </small>
            )}
            {host ? (
              <>
                <button
                  title={
                    settings.music ? tr('Вимкнути музику для всіх') : tr('Увімкнути музику для всіх')
                  }
                  className={settings.music ? '' : 'off'}
                  onClick={() => act('music')}
                >
                  <Music />
                </button>
                {(['muted', 'hidden'] as const).map((k) => {
                  const off = activePlayers.length > 0 && activePlayers.every((p) => p[k])
                  const label =
                    (off ? tr('Дозволити всі ') : tr('Вимкнути всі ')) +
                    (k === 'muted' ? tr('мікрофони') : tr('камери')) +
                    tr(' за столом')
                  return (
                    <button
                      className={'all-media ' + (off ? 'off' : '')}
                      key={k}
                      disabled={!activePlayers.length}
                      title={label}
                      aria-label={label}
                      onClick={() => act(k === 'muted' ? 'muteAll' : 'hideAll', { value: !off })}
                    >
                      <Users />
                      {k === 'muted' ? off ? <MicOff /> : <Mic /> : off ? <VideoOff /> : <Video />}
                    </button>
                  )
                })}
                {floorControl(v.phase) && (
                  <button
                    className={'floor-switch ' + (v.openFloor ? 'chosen' : '')}
                    aria-pressed={!!v.openFloor}
                    title={
                      v.openFloor
                        ? tr('Повернути обмеження за фазою')
                        : tr('Дозволити говорити всім активним гравцям')
                    }
                    onClick={() => act('openFloor', { value: !v.openFloor })}
                  >
                    <MessagesSquare />
                    <span>{v.openFloor ? restrict : tr('Дати слово всім')}</span>
                  </button>
                )}
                <button title={tr('Скасувати')} disabled={!v.undo} onClick={() => act('undo')}>
                  <Undo2 />
                </button>
                <button
                  title={tr('Відкрити лог гри')}
                  aria-label={tr('Відкрити лог гри')}
                  onClick={() => show('log')}
                >
                  <ScrollText />
                </button>
                <button title={tr('Повторити крок')} disabled={!v.redo} onClick={() => act('redo')}>
                  <Redo2 />
                </button>
                {v.restore && (
                  <button className="primary" onClick={() => show('restore')}>
                    {tr('Відновити партію')}
                  </button>
                )}
                {v.phase === 'LOBBY' && (
                  <button onClick={() => show('composition')}>
                    {tr('Склад · ')}
                    {v.players.length - 1}/{settings.seats}
                  </button>
                )}
                {v.phase === 'LOBBY' && !v.restore && (
                  <button onClick={() => act('manualDeal')}>{tr('Роздати ролі по черзі')}</button>
                )}
                {!final && !v.restore && v.phase !== 'VOTE' && (
                  <>
                    {!untimed && (
                      <>
                        <button title={tr('Старт або пауза')} onClick={() => act('timer')}>
                          {v.timer.end && seconds ? <Pause /> : <Play />}
                        </button>
                        <button
                          title={tr('Скинути час')}
                          onClick={() => act('timer', { value: 'reset' })}
                        >
                          <RotateCcw />
                        </button>
                        <button onClick={() => act('timer', { value: 'add' })}>{tr('+15 с')}</button>
                      </>
                    )}
                    {canBuzz(v) && (
                      <button onClick={() => act('buzz')}>
                        <MessagesSquare />
                        {tr('Балаган · 60 с')}
                      </button>
                    )}
                    {v.phase === 'SPEECH' && !v.turnDone && !v.nominated && !v.passed && !v.reminder && (
                      <button onClick={() => act('remind', { seat: v.speaker })}>
                        {tr('Нагадати №')}
                        {v.speaker}
                      </button>
                    )}
                    {needsConfirmation(v) ? (
                      <button
                        className="primary confirm-choice"
                        disabled={!!v.nextIssue}
                        onClick={(e) => {
                          if (e.detail < 2) act('confirmTurn')
                        }}
                      >
                        <Check />
                        {nextLabel(v)}
                      </button>
                    ) : (
                      <button
                        className="primary"
                        disabled={!!v.nextIssue}
                        onClick={(e) => {
                          if (e.detail < 2) act('next')
                        }}
                      >
                        {nextLabel(v)}
                        <SkipForward />
                      </button>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <strong>
                  №{v.me} · <span data-private>{me?.name}</span>
                </strong>
                {canAnnotate(v) && (
                  <button
                    title={tr('Нотатник')}
                    className={dialog === 'notes' ? 'chosen' : ''}
                    onClick={() => show('notes')}
                  >
                    <NotebookPen />
                  </button>
                )}
                {canReact(v.phase, me) && (
                  <>
                    <button
                      onClick={() => toggleClaim(!claim)}
                      aria-expanded={claim}
                      aria-controls="claims"
                      className={claim ? 'chosen' : ''}
                      title={tr('Заявити')}
                    >
                      <Drama /> <span>{tr('Заявити')}</span>
                    </button>
                    {claim && <Claims v={v} act={act} close={() => toggleClaim(false)} />}
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
      {obs && mix && (
        <Modal title={tr('Звук OBS')} close={() => mixer(false)}>
          {sound}
        </Modal>
      )}
      {dialog === 'mvp' && v.mvpBallot ? (
        <Modal title={tr('Голосування за MVP')} close={() => show('')}>
          <MvpBallot key={v.mvpBallot.round} v={v} act={act} />
        </Modal>
      ) : checking ? (
        <Modal title={tr('Перевірка пристроїв')} close={() => closeCheck(false)}>
          <DeviceCheck
            layout={v.settings.cardLayout}
            seat={v.me}
            {...{ devices, edit, inputs }}
            error={outputError}
            confirm={() => closeCheck(true)}
          />
        </Modal>
      ) : (
        dialog && (
          <Modal
            close={() => show('')}
            title={
              dialog === 'log'
                ? tr('Лог гри')
                : dialog === 'composition'
                  ? tr('Місця та ролі')
                  : dialog === 'newGame'
                    ? tr('Почати нову гру?')
                    : dialog === 'ballots'
                      ? tr('Голосування за днями')
                      : dialog === 'notes'
                        ? tr('Нотатник')
                        : dialog === 'guide'
                          ? tr('Довідник ролей')
                          : dialog === 'restore'
                            ? tr('Відновлення партії')
                            : dialog === 'edit'
                              ? '№' + seat + ' · ' + (current?.name || '')
                              : dialog === 'help'
                                ? tr('Підказки')
                                : dialog === 'role'
                                  ? tr('Ваша роль')
                                  : tr('Налаштування')
            }
          >
            {dialog === 'log' && host ? (
              <div className="game-log" data-private>
                <small>{tr('Тільки для ведучого · останні події зверху')}</small>
                {!v.log.length && <p>{tr('У цій партії ще не було ходів.')}</p>}
                <ol reversed>
                  {v.log
                    .map((entry, i) => (
                      <li key={i}>
                        <small>
                          {entry.phase === 'DEAL' || entry.phase === 'LOBBY'
                            ? tr(phases[entry.phase])
                            : entry.night
                              ? tr('Ніч ') + entry.night
                              : tr('День ') + entry.day}
                          {entry.text !== phases[entry.phase] && ' · ' + tr(phases[entry.phase])}
                        </small>
                        <div>{gameText(entry.text)}</div>
                      </li>
                    ))
                    .reverse()}
                </ol>
              </div>
            ) : dialog === 'composition' && host && v.phase === 'LOBBY' ? (
              <Composition v={v} act={act} close={() => show('')} />
            ) : dialog === 'newGame' && host && final ? (
              <>
                <p>
                  {tr(
                    'Усі учасники залишаться на своїх місцях. Старі ролі, статуси, нотатки, голоси й журнал буде видалено з обох збережень. Повернути партію вже не вийде.',
                  )}
                </p>
                <p>{tr('Посилання на стіл, пульт і OBS та налаштування кімнати залишаться.')}</p>
                {error && <p role="alert">{error}</p>}
                <div className="row wrapline">
                  <button onClick={() => show('')}>{tr('Залишити підсумки')}</button>
                  <button className="primary" onClick={() => act('newGame', { value: true })}>
                    {tr('Відкрити чисте лобі')}
                  </button>
                </div>
              </>
            ) : dialog === 'ballots' ? (
              <BallotHistory v={v} />
            ) : dialog === 'guide' ? (
              <Handbook />
            ) : dialog === 'notes' && canAnnotate(v) ? (
              <Notebook v={v} />
            ) : dialog === 'restore' && v.restore ? (
              <>
                <Restore v={v} act={act} />
                {error && <p role="alert">{error}</p>}
              </>
            ) : dialog === 'edit' ? (
              <Edit invite={invite} key={seat} {...{ v, seat, act }} close={() => show('')} />
            ) : dialog === 'help' ? (
              host ? (
                <>
                  <p>
                    {tr(
                      'Вимкнений вами мікрофон залишається заблокованим до вашого дозволу, навіть під час промови, балагану й після фіналу. Стрімер сам керує своїм голосом в OBS. Якщо ви приховаєте камеру живого гравця за столом, вона залишиться в ефірі.',
                    )}
                  </p>
                  <p>
                    {tr(
                      'Під час промови кнопка з бульбашкою на картці дає слово до кінця ходу. «Дати слово всім» діє на промовах, захисті, перестрілці й голосуванні до повторного натискання. Підтвердьте вибір або відсутність підозри окремою кнопкою. Потім передайте слово. До голосування можна зняти підозру на картці. Під час промов цього гравця можна виставити знову. Натисніть «Завершити промови». Якщо підозрюваний один, перейдіть до рішення про виключення без самозахисту й голосування. Якщо їх кілька, дайте кожному 30 секунд на самозахист у порядку виставлення. Далі дайте час на рішення й запустіть голосування. Після завершення таймера сервер зарахує пропущені голоси останньому виставленому. «Повернутись до столу» закриває результати на пульті й в OBS. Надайте засудженому гравцю 30 секунд на прощальну промову, а потім натисніть «Виключити №…». Після початку дня можна запустити хвилину балагану. Ви самі починаєте промови, коли готові.',
                    )}
                  </p>
                  <p>
                    {tr(
                      'Відкрийте меню картки, щоб змінити фоли, статус або надати імунітет до ночі. Уночі спершу зачекайте, поки місто засне. Натисніть «Почати знайомство» у першу ніч або перейдіть до першого ходу в наступні ночі. Натисніть картку, щоб запропонувати ціль. Пунктир позначає пропозицію, суцільна рамка — прийнятий вибір. Меню гравця відкривається правою кнопкою або довгим дотиком. Підтвердьте нічний вибір, потім почніть наступний хід. Якщо спокусниця заблокувала єдиного учасника ходу, переходьте далі без підтвердження. Усі дії є в журналі між стрілками. Завершіть ніч, звірте підсумки й натисніть «Розбудити місто», щоб перейти до дня. У фіналі «До обговорення» закриває банер перемоги на пульті й в OBS.',
                    )}
                  </p>
                  <p>
                    {tr(
                      'Space — таймер · N — далі · Ctrl + Z / Y — скасувати / повторити · 1–9, 0 та Alt + 1–5 — місця 1–15. Під час голосування виберіть спочатку автора голосу.',
                    )}
                  </p>
                </>
              ) : (
                <p>
                  {tr(
                    'За промову можна виставити одного гравця. Змініть номер або скасуйте необов’язкове виставлення до підтвердження ведучим. Номер біля підозри показує, хто її висунув. Мітки з оком підтверджені й захищені від зміни. Натисніть мітку на картці, щоб обрати приватну позначку. Щоб обрати ціль уночі, натисніть картку або номер. Пропозицію ведучого можна підтвердити або відхилити. Якщо мікрофон заблоковано, причина з’явиться біля кнопок. Живі гравці можуть натиснути «Заявити». Удень заяви бачать усі, вночі вони доступні лише живим мафіозі та Дону після початку знайомства або нічних ходів.',
                  )}
                </p>
              )
            ) : dialog === 'role' ? (
              <>
                <Art seat={v.me} role={me?.role} v={v} />
                <h2>{me?.role && tr(roles[me.role])}</h2>
                <p>{me?.role && tr(descriptions[me.role])}</p>
                {v.intel.map((x) => (
                  <p key={x}>{gameText(x)}</p>
                ))}
              </>
            ) : (
              <>
                <Language />
                {host && (
                  <section className="game-links">
                    <h3>{tr('Посилання на гру')}</h3>
                    {links.map(([name, link]) => (
                      <div key={name} className="row between">
                        <a href={link} target="_blank" rel="noreferrer">
                          {name}
                        </a>
                        <button
                          title={tr('Скопіювати · ') + name}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(link)
                              copied(name)
                            } catch {
                              window.prompt(tr('Скопіюйте посилання'), link)
                            }
                          }}
                        >
                          {copyText === name ? <Check /> : <Copy />}
                        </button>
                      </div>
                    ))}
                    <RotateGuests rotate={() => act('rotateGuests', { value: true })} />
                    {owner && (
                      <>
                        <small>
                          {tr('Гостям надсилайте лише перше посилання. Сцена OBS приватна.')}
                        </small>
                        <HostAccess id={id} />
                      </>
                    )}
                  </section>
                )}
                <h3>{tr('Звук')}</h3>
                <small>
                  {tr(
                    '«Мій мікрофон» змінює звук для інших. Золота частина шкали — підсилення понад 100%. Решта повзунків діє лише для вас.',
                  )}
                </small>
                {sound}
                <div className="row wrapline device-actions">
                  <button
                    onClick={() => {
                      show('')
                      void diagnose()
                    }}
                  >
                    <RefreshCw />
                    {tr('Перевірити й відновити зв’язок')}
                  </button>
                  <button onClick={checkDevices}>
                    <Headset />
                    {tr('Перевірка пристроїв')}
                  </button>
                  <button
                    onClick={() => {
                      retry()
                      show('')
                    }}
                  >
                    {tr('Перепідключити медіа')}
                  </button>
                </div>
                <label className="lite-control">
                  <input
                    type="checkbox"
                    checked={!graphics.simplified}
                    disabled={!!graphics.prefers}
                    onChange={(e) => graphics.change(!e.target.checked)}
                  />
                  <span>
                    <strong>{tr('Покращені анімації')}</strong>
                    <small>
                      {tr('Нахил карток, плавні переходи, ефекти нічних дій і вибуття.')}
                      {graphics.prefers
                        ? tr('Зменшення руху увімкнено в системі.')
                        : tr('Вибір діє лише в цьому браузері.')}
                    </small>
                  </span>
                </label>
                {graphics.custom && (
                  <button onClick={() => graphics.change(undefined)}>
                    {tr('Як у налаштуваннях кімнати')}
                  </button>
                )}
                <p>
                  {tr('Відео · ')}
                  {v.codec.toUpperCase()}
                </p>
                {host && (
                  <div className="editor">
                    <SceneSettings settings={settings} change={(key, value) => act(key, { value })} />
                    <label>
                      {tr('Нічні рішення')}
                      <Select
                        value={settings.nightMode}
                        onChange={(e) => act('nightMode', { value: e.target.value })}
                      >
                        {Object.entries(modes)
                          .filter(([k]) => k !== 'HOST_MANUAL')
                          .map(([k, title]) => (
                            <option key={k} value={k}>
                              {tr(title)}
                            </option>
                          ))}
                      </Select>
                      <small>
                        {tr('Ціль може підтвердити гравець або ведучий за нього. Хід завершує ведучий.')}
                      </small>
                    </label>
                    <label>
                      {tr('Стрімер в OBS · усі фази')}
                      <Select
                        value={v.streamer || 0}
                        onChange={(e) => act('streamer', { seat: +e.target.value || undefined })}
                      >
                        <option value={0}>{tr('Немає')}</option>
                        {v.players
                          .filter((p) => p.seat && !['ELIMINATED_DISCONNECT', 'LEFT'].includes(p.status))
                          .map((p) => (
                            <option key={p.seat} value={p.seat}>
                              №{p.seat} · {p.name}
                            </option>
                          ))}
                      </Select>
                    </label>
                    <button onClick={() => normalize(!balance)}>
                      {balance && <Check />}
                      {tr(' Вирівняти гучність усіх')}
                    </button>
                    {(['compat', 'spoilers', 'obsNight', 'effects'] as const).map((k) => (
                      <button
                        key={k}
                        className="rule-toggle"
                        title={tr(rules[k][1])}
                        aria-pressed={snapshot!.settings[k]}
                        onClick={() => act(k)}
                      >
                        {snapshot!.settings[k] && <Check />}
                        <span>
                          {tr(rules[k][0])}
                          {k === 'effects' ? tr(' · для кімнати') : ''}
                        </span>
                      </button>
                    ))}
                    {v.phase !== 'LOBBY' && v.phase !== 'DEAL' && (
                      <Select
                        defaultValue=""
                        aria-label={tr('Визначити переможця')}
                        onChange={(e) => {
                          if (e.target.value) act('winner', { value: e.target.value })
                          show('')
                        }}
                      >
                        <option value="">{tr('Визначити переможця…')}</option>
                        {['Перемога міста', 'Перемога мафії', 'Перемога маніяка', 'Нічия'].map((w) => (
                          <option key={w} value={w}>
                            {tr(w)}
                          </option>
                        ))}
                      </Select>
                    )}
                    {owner && <a href="/setup">{tr('Повернутися до майстра')}</a>}
                  </div>
                )}
              </>
            )}
          </Modal>
        )
      )}
    </div>
  )
  return obs ? <BroadcastViewport height={settings.obsHeight}>{table}</BroadcastViewport> : table
}
