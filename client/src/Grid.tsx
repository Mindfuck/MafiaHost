import { Brass, afterLayout, settleOverlay, useCardFX } from './Noir'
import { playEffect } from './effects'
import { arrange } from './fitCards'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  BadgeX,
  Eye,
  Shield,
  Flag,
  MousePointer2,
  Check,
  CircleHelp,
  HeartPulse,
  ScanEye,
  Ban,
  Search,
  Swords,
  LogOut,
  Minus,
  Tag,
  Grip,
  Vote,
  Video,
  Mic,
  Cable,
  Crosshair,
  Gavel,
  MessageCircleMore,
  MicOff,
  Crown,
  VideoOff,
  Moon,
  Skull,
  UserRound,
} from 'lucide-react'
import type { Room } from 'livekit-client'
import {
  alive,
  inDiscussion,
  passLabel,
  finalStatuses,
  canWithdraw,
  nominationTaken,
  studioPortraits,
  dealDisplayMs,
  canAnnotate,
  canReact,
  onAirRoles,
  nights,
  type Act,
  floorControl,
  hasFloor,
  marks,
  type Mark,
  type NightMark,
  type ReactionData,
  phases,
  roles,
  statuses,
  tieChoices,
  type View,
  type Role,
} from '../../shared/model'
import { MarkPicker, useSeatDrag } from './GameUI'
import { Camera, participant } from './media'

import { SymbolForRole, Reaction } from './Insignia'
type Toggle = (type: 'hidden' | 'muted' | 'interject', seat: number, value: boolean) => void

export function Art({ role, seat, v }: { role?: Role; seat: number; v: View }) {
  const theme = v.settings.theme
  if (['deco', 'midnight'].includes(theme))
    return (
      <div className={'art crest ' + theme}>
        <div>{role ? <SymbolForRole role={role} /> : <Crown />}</div>
      </div>
    )
  const holiday = theme === 'newyear' || theme === 'halloween'
  const cell =
    theme === 'lebiga' && role
      ? (v.players.find((p) => p.seat === seat && p.role === role)?.portrait ??
        v.dealCards?.find((p) => p.seat === seat && p.role === role)?.portrait ??
        studioPortraits[role][seat % studioPortraits[role].length])
      : 24
  const pack = holiday || cell < 0 ? 'noir' : theme
  const cols = pack === 'lebiga' ? 5 : 4
  const n = pack === 'lebiga' ? cell : (role ? Object.keys(roles).indexOf(role) : 7) * 2 + (seat % 2)
  // Frame tall portraits inside their own cell, away from seams and hands.
  const crop =
    pack === 'lebiga' ? 0.956 : pack === 'noir' && (role === 'don' || role === 'escort') ? 0.74 : 0.978
  return (
    <div
      className={'art' + (holiday ? ' portrait ' + theme : '')}
      style={{
        backgroundImage: 'url(/assets/themes/' + pack + '/roles.png)',
        backgroundSize: (cols * 100) / crop + '% ' + (cols * 100) / crop + '%',
        backgroundPosition:
          (((n % cols) + (1 - crop) / 2) * 100) / (cols - crop) +
          '% ' +
          ((Math.floor(n / cols) + (pack === 'lebiga' ? (1 - crop) / 2 : 0.01)) * 100) / (cols - crop) +
          '%',
      }}
    />
  )
}
type Person = View['players'][number]
const nightIcons = {
  DOCTOR: [HeartPulse, 'Лікування'],
  DOCTOR_CHECK: [ScanEye, 'Пошук маніяка'],
  ESCORT: [Ban, 'Блокування'],
  MAFIA: [Crosshair, 'Постріл'],
  DON: [Search, 'Дон'],
  SHERIFF: [ScanEye, 'Шериф'],
  MANIAC: [Swords, 'Напад'],
} as const

// Measure the labels in the actual tile. OBS scales its whole scene, so use
// layout widths (not transformed screen coordinates) and re-fit after font loads.
function useTileLabels() {
  const head = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const header = head.current!
    const tile = header.parentElement!
    const caption = tile.querySelector<HTMLElement>('.caption')!
    function fit() {
      const row = header.querySelector<HTMLElement>('.tile-flags')
      if (row) {
        const labels = [...row.querySelectorAll<HTMLElement>('i, .visits b')]
        row.removeAttribute('data-icons')
        for (const label of labels) label.hidden = false
        // Prefer recent checks over older entries. Keep as many complete labels as fit.
        for (const label of labels.reverse()) {
          if (row.scrollWidth <= row.clientWidth) break
          label.hidden = true
        }
        if (row.scrollWidth > row.clientWidth) row.setAttribute('data-icons', '')
      }
      const name = caption.querySelector('b')
      const role = caption.querySelector<HTMLElement>('em[data-role] i, .my-mark span')
      if (name && role) {
        role.hidden = false
        role.hidden =
          name.scrollWidth > name.clientWidth ||
          caption.scrollWidth > caption.clientWidth ||
          role.parentElement!.scrollWidth > role.parentElement!.clientWidth
      }
      const status = caption.querySelector<HTMLElement>('.final-status i')
      if (status) {
        status.hidden = false
        status.hidden = status.scrollWidth > status.clientWidth
      }
    }
    const resize = new ResizeObserver(fit)
    resize.observe(tile)
    const changes = new MutationObserver(fit)
    for (const element of [header, caption])
      changes.observe(element, { childList: true, characterData: true, subtree: true })
    document.fonts.addEventListener('loadingdone', fit)
    fit()
    return () => {
      resize.disconnect()
      changes.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [])
  return head
}

function Visits({ marks }: { marks: NightMark[] }) {
  if (!marks.length) return null
  const items = marks.map(({ night, phase, actors, result, state }) => {
    const [symbol, action] = nightIcons[phase as keyof typeof nightIcons]
    const Icon =
      state === 'confirmed' && ['DON', 'DOCTOR_CHECK', 'SHERIFF'].includes(phase) ? Eye : symbol
    const label = result && result !== action ? action + ' · ' + result : action
    const status = state === 'proposal' ? 'Пропозиція' : state === 'choice' ? 'Вибір' : 'Затверджено'
    const title =
      'Ніч ' +
      night +
      ' · ' +
      status +
      ' · ' +
      phases[phase] +
      ' · №' +
      actors.join(', №') +
      ' · ' +
      label
    return { Icon, title, night, phase, label, state }
  })
  return (
    <div data-private className="visits" title={items.map((x) => x.title).join('\n')}>
      {items.map(({ Icon, title, night, phase, label, state }) => (
        <span key={title} data-action={phase} data-state={state} title={title} aria-label={title}>
          <Icon aria-hidden />
          <small>{state === 'proposal' ? '?' : state === 'choice' ? '…' : night}</small>
          <b>{label}</b>
        </span>
      ))}
    </div>
  )
}

// The sheriff only learns faction membership. Never infer Don from that result.
function knownRole(v: View, p: Person) {
  if (v.user !== 'play' || !p.seat || p.seat === v.me || inDiscussion(v)) return
  if (p.role) return p.role
  const known = v.history.find(
    (x) => x.target === p.seat && ['Мафія', 'Шериф', 'Маніяк'].includes(x.result),
  )
  return known?.result === 'Мафія'
    ? 'mafia'
    : known?.result === 'Шериф'
      ? 'sheriff'
      : known?.result === 'Маніяк'
        ? 'maniac'
        : undefined
}

function Suspicion({ v, seat, act }: { v: View; seat: number; act: Act }) {
  if (v.proposals?.includes(seat))
    return (
      <span className="badge draft-badge" title="Попередній вибір">
        <MousePointer2 />
        <i>Вибір</i>
      </span>
    )
  const by = v.nominatedBy?.[seat]
  if (
    !v.nominees.includes(seat) &&
    !(
      v.phase === 'RESULTS' &&
      v.outcome?.ballot !== undefined &&
      v.ballots?.[v.outcome.ballot]?.candidates.includes(seat)
    )
  )
    return null
  const author = by === 0 ? 'Ведучий' : by ? '№' + by : ''
  const title = 'Підозра' + (author ? ' від ' + author : '')
  const label = (
    <>
      <Flag />
      <i>Підозра</i>
      {author}
    </>
  )
  if (v.user === 'host' && canWithdraw(v, seat))
    return (
      <button
        className="badge suspicion"
        title={title + ' · Натисніть, щоб зняти'}
        aria-label={'Зняти підозру з №' + seat}
        onClick={() => act('withdrawNomination', { seat })}
      >
        {label}
      </button>
    )
  return (
    <span className="badge suspicion" title={title} aria-label={title}>
      {label}
    </span>
  )
}
function Tile({
  lite,
  v,
  p,
  room,
  bubble,
  mark,
  markRole,
  act,
  who,
  drag,
  toggle,
  edit,
}: {
  v: View
  p: Person
  room?: Room
  toggle: Toggle
  lite: boolean
  bubble?: ReactionData
  mark?: Mark
  markRole: () => void
  act: Act
  who: number
  drag: string
  edit: () => void
}) {
  const head = useTileLabels()
  const peer = participant(room, p.mediaSeat ?? p.seat)
  const cause =
    p.status === 'LEFT'
      ? LogOut
      : p.status === 'ELIMINATED_DISCONNECT'
        ? Cable
        : p.status === 'ELIMINATED_VOTE'
          ? Gavel
          : p.status === 'ELIMINATED_FOULS'
            ? BadgeX
            : p.status === 'ELIMINATED_NIGHT'
              ? Crosshair
              : Skull
  const Icon = alive(p) ? Check : cause
  const extra = v.interjection === p.seat
  const offer = (extra ? 'Забрати слово' : 'Дати слово') + ' · №' + p.seat
  const final = inDiscussion(v)
  const known = knownRole(v, p)
  const ballot = v.outcome?.ballot
  const choices = ballot === undefined ? v.votes : (v.ballots?.[ballot]?.votes ?? {})
  const votes = Object.values(choices).filter((x) => x === p.seat).length
  const obs = v.user === 'broadcast',
    host = p.seat === 0
  const status = final ? finalStatuses[p.status] : statuses[p.status]
  const out = !alive(p),
    live =
      out &&
      p.camera &&
      peer?.isCameraEnabled &&
      (final || (v.streamer === p.seat && (obs || v.me === p.seat)))
  const notes = !known && canAnnotate(v) && !host && p.seat !== v.me && !out
  const director = v.user === 'host'
  const night = nights.includes(v.phase)
  const active =
    (director || (obs && night && v.settings.obsNight)) &&
    !host &&
    ((night && (v.actors.includes(p.seat) || v.blockedActors.includes(p.seat))) ||
      v.speaker === p.seat ||
      (v.phase === 'DUEL' && v.duel.includes(p.seat)))
  const turnLabel = v.blockedActors.includes(p.seat)
    ? 'Дію заблоковано'
    : (v.pending[p.seat] ?? v.actions[p.seat]) === 0
      ? passLabel(v.phase)
      : v.meeting
        ? 'Знайомство'
        : 'Хід'
  const options = director ? v.targetsByActor?.[who] : v.targets
  const voting = v.phase === 'VOTE'
  const tieBreak = director && tieChoices(v).includes(p.seat)
  const ballotNow = v.voteQueue?.[0] === p.seat
  const mode = voting ? v.settings.dayMode : v.settings.nightMode
  const accept = !director && v.pending[who] === p.seat
  const pick =
    (night || voting) &&
    !obs &&
    !host &&
    (director || accept || (mode === 'AUTO' && v.pending[who] === undefined)) &&
    options?.includes(p.seat)
  const pending =
    (night || voting) && (obs ? Object.values(v.pending).includes(p.seat) : v.pending[who] === p.seat)
  const selected =
    (night || (voting && !obs)) &&
    (v.inspection?.target === p.seat ||
      (obs &&
        Object.entries(v.actions).some(
          ([actor, n]) => n === p.seat && v.pending[+actor] === undefined,
        )) ||
      (v.actions[who] === p.seat && v.pending[who] === undefined))
  const nominate =
    !v.turnDone &&
    ((!director && v.phase === 'DAY') || v.phase === 'SPEECH') &&
    !host &&
    !out &&
    (director
      ? v.players.some((x) => x.seat === v.speaker && alive(x))
      : (v.phase === 'DAY' || v.speaker === v.me) && canAnnotate(v)) &&
    p.seat !== (director ? v.speaker : v.me)
  const movable = director && !host && (v.phase === 'LOBBY' || v.draft?.includes(p.seat))
  const own = v.players.find((x) => x.seat === v.me)
  const visits = v.history.filter((x) => x.target === p.seat)
  const negative = visits.find((x) => ['Не шериф', 'Не мафія', 'Не маніяк'].includes(x.result))
  const negativeRole =
    negative?.phase === 'DON' ? 'sheriff' : negative?.phase === 'DOCTOR_CHECK' ? 'maniac' : 'mafia'
  const animate = !lite && v.settings.effects
  const reveal = obs && onAirRoles(v.phase, v.settings) && p.role
  const frameRole = known ?? p.role ?? (notes && mark && mark in roles ? (mark as Role) : undefined)
  const selectable = pick || (nominate && !nominationTaken(v, p.seat)) || tieBreak
  const blocked =
    director &&
    !host &&
    !movable &&
    !selectable &&
    (out ||
      active ||
      v.speaker === p.seat ||
      v.targetsByActor ||
      v.phase === 'SPEECH' ||
      v.outcome?.decide)
  return (
    <div
      data-seat={p.seat}
      data-fade={animate || undefined}
      data-role={frameRole}
      data-action={!frameRole && !final ? visits[0]?.phase : undefined}
      className={[
        'tile',
        final ? 'final-seat' : '',
        drag,
        movable ? 'movable' : '',
        active ? 'active-turn' : '',
        selectable ? 'can-pick' : blocked ? 'unavailable' : '',
        !final && v.nominated === p.seat ? 'proposed' : '',
        ballotNow ? 'ballot-now' : '',
        v.outcome?.selected === p.seat ? 'targeted' : '',
        v.speaker === p.seat && !host ? 'speaker' : '',
        pending ? 'proposed' : selected ? 'targeted' : '',
        host ? 'presenter' : '',
        out && !live && !final ? 'departed' : '',
        live && !final ? 'streamer' : '',
        frameRole ? 'identity' : visits.length && !final ? 'visited' : '',
        p.mic && peer?.isSpeaking ? 'speaking' : '',
        v.user === 'host' && !host ? 'editable' : '',
      ].join(' ')}
      onContextMenu={(e) => {
        if (director && !host) {
          e.preventDefault()
          edit()
        }
      }}
      onClick={(e) => {
        if ((e.target as Element).closest('button')) return
        if (tieBreak) act('tieBreak', { target: p.seat })
        else if (pick) act(accept ? 'accept' : 'pick', { seat: who, target: p.seat })
        else if (nominate) act('nominate', { target: p.seat })
      }}
    >
      <Brass />
      {v.blocked && p.seat === v.me && (
        <div className="blocked-seat" data-private>
          <Ban aria-label="Дію заблоковано" />
        </div>
      )}
      {movable && (
        <Grip
          className="handle"
          aria-label={v.phase === 'DEAL' ? 'Перетягнути роль' : 'Перетягнути гравця'}
        />
      )}
      {out && !live && !final ? (
        <div key={p.status} className="farewell" data-cause={p.status}>
          <div className="seal">
            <Icon />
          </div>
          <strong>{p.status === 'ELIMINATED_VOTE' ? 'Заголосовано' : statuses[p.status]}</strong>
        </div>
      ) : !p.visible ? (
        <Moon className="placeholder" />
      ) : (
        <>
          {(p.role || host) && !final ? (
            <div className="sitter" data-private>
              <Art role={p.role} seat={p.seat} v={v} />
            </div>
          ) : final && !host && p.role ? (
            <div className="final-portrait" data-private>
              <Art seat={p.seat} role={p.role} v={v} />
            </div>
          ) : !p.camera ? (
            <VideoOff className="placeholder" />
          ) : (
            <UserRound className="placeholder" />
          )}
          {p.camera && (
            <Camera final={final && !host} p={peer} frame={v.frames?.[p.mediaSeat ?? p.seat]} />
          )}
        </>
      )}
      {live && !final && (
        <strong className="on-air">
          {statuses[p.status]}
          {obs && p.seat === v.streamer ? ' · В ефірі' : ''}
        </strong>
      )}
      <>
        <div className="tile-head" ref={head}>
          <div className="topline">
            <span className="seat-name">
              {p.seat ? (
                '№' + p.seat
              ) : (
                <>
                  <Crown /> Ведучий
                </>
              )}
            </span>
            {!final && (
              <>
                {!obs && !out && p.hidden && <VideoOff />}
                {!out && (!p.mic || !peer?.isMicrophoneEnabled) ? <MicOff /> : null}
                {!obs && !out && p.fouls > 0 && (
                  <span className="fouls" title={'Фоли · ' + p.fouls}>
                    {'●'.repeat(p.fouls)}
                  </span>
                )}
              </>
            )}
          </div>
          {!final && v.user === 'host' && !host && alive(p) && !v.kicked?.includes(p.seat) && (
            <div className="quick-media">
              {floorControl(v.phase) && !v.openFloor && !p.muted && !hasFloor(v, p.seat) && (
                <button
                  className="interject"
                  title={offer}
                  aria-label={offer}
                  aria-pressed={extra}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggle('interject', p.seat, !extra)
                  }}
                >
                  <MessageCircleMore />
                </button>
              )}
              {(['muted', 'hidden'] as const).map((k) => {
                const name =
                  (p[k] ? 'Дозволити ' : 'Вимкнути ') +
                  (k === 'muted' ? 'мікрофон' : 'камеру') +
                  ' за столом · №' +
                  p.seat
                return (
                  <button
                    key={k}
                    title={name}
                    aria-label={name}
                    aria-pressed={!!p[k]}
                    className={p[k] ? 'off' : ''}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(k, p.seat, !p[k])
                    }}
                  >
                    {k === 'muted' ? (
                      p.muted ? (
                        <MicOff />
                      ) : (
                        <Mic />
                      )
                    ) : p.hidden ? (
                      <VideoOff />
                    ) : (
                      <Video />
                    )}
                  </button>
                )
              })}
            </div>
          )}
          {!final && !host && (
            <div className="tile-flags">
              <Suspicion v={v} seat={p.seat} act={act} />
              {p.immune && (
                <span className="badge shield" title="Імунітет від виключення до ночі">
                  <Shield />
                  <i>Імунітет</i>
                </span>
              )}
              {!obs && votes > 0 && (
                <span className="badge count" aria-label={'Отримано голосів · ' + votes}>
                  {votes}
                  <Vote />
                </span>
              )}
              <div className="turn-info">
                {ballotNow && !pending && !selected && (
                  <span className="turn-tag" title="Голосування">
                    <Vote />
                    <i>Голосування</i>
                  </span>
                )}
                {(pending || selected || active) && (
                  <span
                    data-private
                    className="turn-tag"
                    title={pending ? 'Пропозиція' : selected ? 'Обрано' : turnLabel}
                  >
                    {' '}
                    {pending ? <CircleHelp /> : selected ? <Check /> : <ScanEye />}
                    <i>
                      {pending ? (obs ? 'Пропозиція' : 'Підтвердити?') : selected ? 'Обрано' : turnLabel}
                    </i>
                  </span>
                )}
                {!known && negative && (
                  <span
                    className="negative-clue"
                    data-private
                    data-action={negative.phase}
                    title={'Ніч ' + negative.night + ' · ' + negative.result}
                    aria-label={negative.result}
                  >
                    <SymbolForRole role={negativeRole} />
                  </span>
                )}
                <Visits marks={v.nightMarks.filter((x) => x.target === p.seat)} />
              </div>
            </div>
          )}
        </div>
        <div className="caption">
          {p.seat > 0 && (
            <b data-private title={p.name}>
              {p.name}
            </b>
          )}
          {final && !host && (
            <span className="final-status" data-status={p.status} title={status} aria-label={status}>
              <Icon />
              <i>{status}</i>
            </span>
          )}
          {known && (
            <em
              className="known-role"
              onClick={(e) => e.stopPropagation()}
              data-role={known}
              data-private
              title={'Підтверджено · ' + roles[known]}
              aria-label={'Підтверджено · ' + roles[known]}
            >
              <Eye />
              <SymbolForRole role={known} />
              <i>{roles[known]}</i>
            </em>
          )}
          {!final && !!choices[p.seat] && <em className="cast-vote">→ №{choices[p.seat]}</em>}
          {!known && p.role && (!obs || reveal) && (
            <em data-private data-role={p.role} title={roles[p.role]}>
              {reveal && !final && <Art role={p.role} seat={p.seat} v={v} />}
              <SymbolForRole role={p.role} /> <i>{roles[p.role]}</i>
            </em>
          )}
          {notes && (
            <button
              className="my-mark"
              data-private
              data-role={mark}
              aria-label={'Мітка №' + p.seat}
              title={mark ? marks[mark] : 'Позначити гравця'}
              onClick={markRole}
            >
              {mark ? <SymbolForRole role={mark} /> : <Tag />}
              <span>{mark ? marks[mark] : 'Мітка'}</span>
            </button>
          )}
        </div>
      </>
      {!final && !obs && alive(p) && !p.online && <div className="offline">Перепідключення…</div>}

      {bubble &&
        canReact(v.phase, p) &&
        !!bubble.privateTeam === night &&
        (!night || (v.user === 'play' && canReact(v.phase, own))) && (
          <div
            data-private={bubble.privateTeam}
            className={bubble.value.length > 3 || bubble.targets?.length ? 'bubble claim' : 'bubble'}
          >
            {!!bubble.targets?.length && <b>{bubble.targets.map((n) => '№' + n).join(' ')}</b>}
            <Reaction value={bubble.value} />
          </div>
        )}
    </div>
  )
}
type Slot = Person | { seat: number; empty: true }
// Keep one keyed video node per seat. Only a change of layout, roster or
// viewport writes geometry. Hover, votes and server clock ticks never do.
function Matrix({
  people,
  render,
  spotlight = false,
  phase,
  standard = true,
  animate = false,
}: {
  people: Slot[]
  render: (p: Slot) => ReactNode
  spotlight?: boolean
  phase?: string
  standard?: boolean
  animate?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const order = people.map((p) => ('empty' in p ? 'empty' + p.seat : p.seat)).join(',')
  useLayoutEffect(() => {
    const matrix = ref.current!
    const tiles = Array.from(matrix.children) as HTMLElement[]
    const place = (transition: boolean) => {
      const width = matrix.clientWidth,
        height = matrix.clientHeight
      if (!width || !height) return
      const gap = parseFloat(getComputedStyle(matrix).columnGap) || 0
      const layout = arrange(tiles.length, width, height, gap, standard, spotlight)
      const old = tiles.map((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight])
      tiles.forEach((el, i) => {
        const { left, top, width: w, height: h } = layout[i]
        const [x, y, pw, ph] = old[i]
        const moved =
          Math.abs(left - x) > 1 || Math.abs(top - y) > 1 || Math.abs(pw - w) > 1 || Math.abs(ph - h) > 1
        if (moved) cancelSlide(el)
        const ready = !!el.style.width
        Object.assign(el.style, {
          left: left + 'px',
          top: top + 'px',
          width: w + 'px',
          height: h + 'px',
        })
        if (ready && moved && transition && animate && pw && ph && el.animate) {
          el.animate(
            [
              {
                transform:
                  'translate(' +
                  (x - left) +
                  'px,' +
                  (y - top) +
                  'px) scale(' +
                  pw / w +
                  ',' +
                  ph / h +
                  ')',
              },
              { transform: 'none' },
            ],
            { id: 'seat-shift', duration: 620, easing: 'cubic-bezier(.28,.64,.24,1)' },
          )
        }
      })
    }
    // The parent reserves space for this phase's controls in a layout effect.
    // Place the seats once after that measurement, before the browser paints.
    let firstFrame = true
    const ob = new ResizeObserver(() => {
      place(firstFrame)
      firstFrame = false
    })
    ob.observe(matrix)
    return () => ob.disconnect()
  }, [order, standard, spotlight, animate, phase])
  return (
    <div ref={ref} className={'matrix placed' + (standard ? ' uniform' : ' flexible')}>
      {people.map((p) => render(p))}
    </div>
  )
}
function cancelSlide(el: HTMLElement) {
  for (const a of el.getAnimations()) if (a.id === 'seat-shift') a.cancel()
}
export function Grid({
  lite = false,
  v,
  room,
  bubbles,
  toggle,
  act,
  who,
  choose,
}: {
  v: View
  room?: Room
  lite?: boolean
  bubbles: Record<number, ReactionData>
  toggle: Toggle
  act: Act
  who: number
  choose: (seat: number) => void
}) {
  // Resolve departures against the settled roster, without replaying on socket ticks.
  const stage = useRef<HTMLDivElement>(null)
  const previous = useRef(v.players)
  const departures = useRef(new Map<number, string>())
  const revealCheck = useCardFX(v, stage, !lite && v.settings.effects)
  const effects = !lite && v.settings.effects && !inDiscussion(v) && v.phase !== 'LOBBY'
  const arrangement = v.players.map((p) => p.seat + (alive(p) ? '+' : '-')).join()
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = v.players
    if (!effects) return departures.current.clear()
    for (const p of v.players) {
      if (alive(p)) departures.current.delete(p.seat)
      else if (old.some((o) => o.seat === p.seat && alive(o)))
        departures.current.set(p.seat, '№' + p.seat + ' · ' + statuses[p.status])
    }
  }, [v.players, effects])
  const { hover, gestures } = useSeatDrag(v, act)
  const [markAt, openMark] = useState(0)
  const selected = v.players.find((p) => p.seat === markAt && alive(p))
  const id = selected?.mediaSeat ?? markAt
  useEffect(() => {
    openMark(0)
  }, [v.phase, canAnnotate(v)])
  const k = 'role-notes-' + v.id + '-' + (v.players.find((p) => p.seat === v.me)?.mediaSeat ?? v.me)
  const [notes, update] = useState<Record<number, Mark | undefined>>(() =>
    (() => {
      try {
        return JSON.parse(localStorage.getItem(k) || '{}')
      } catch {
        return {}
      }
    })(),
  )
  const focus =
    v.phase === 'DEFENSE' || v.phase === 'SPEECH' || v.phase === 'FAREWELL'
      ? [v.speaker]
      : v.phase === 'DUEL'
        ? v.duel.slice(0, 3)
        : []
  const markRole = (r: Mark) => {
    if (!selected || knownRole(v, selected)) return
    const obj = { ...notes, [id]: notes[id] === r ? undefined : r }
    update(obj)
    try {
      localStorage.setItem(k, JSON.stringify(obj))
    } catch {
      /* keep private marks in memory */
    }
  }
  function tile(p: Slot) {
    const drag = hover?.from === p.seat ? 'drag-source' : hover?.to === p.seat ? 'drag-over' : ''
    if ('empty' in p)
      return (
        <div key={'empty' + p.seat} data-seat={p.seat} className={'tile vacant ' + drag}>
          <Brass />
          <span>№{p.seat}</span>
          <small>Вільне місце</small>
          {v.user === 'host' && v.settings.seats > 4 && (
            <button
              title={'Прибрати місце №' + p.seat}
              onClick={() => act('removeSeat', { seat: p.seat })}
            >
              <Minus />
            </button>
          )}
        </div>
      )
    const edit = () => {
      if (v.user === 'host' && p.seat) choose(p.seat)
    }
    return (
      <Tile
        key={p.seat}
        lite={lite}
        {...{ v, p, room, edit, toggle, act, who, drag }}
        bubble={bubbles[p.seat]}
        mark={notes[p.mediaSeat ?? p.seat]}
        markRole={() => openMark(p.seat)}
      />
    )
  }
  const people: Slot[] =
    v.phase === 'LOBBY'
      ? [
          ...Array.from(
            { length: v.settings.seats },
            (_, i) => v.players.find((p) => p.seat === i + 1) ?? { seat: i + 1, empty: true as const },
          ),
          v.players.find((p) => !p.seat)!,
        ]
      : v.players
  const others = people.filter((p) => !focus.includes(p.seat))
  const packed = v.user !== 'host' && focus.length === 1 && others.length + 1 === people.length
  const ordered = packed ? [people.find((p) => p.seat === focus[0])!, ...others] : people
  useLayoutEffect(() => {
    if (!effects || !departures.current.size) return
    const show = () => {
      for (const [seat, label] of departures.current) {
        const exit = stage.current?.querySelector('[data-seat="' + seat + '"] :is(.farewell, .on-air)')
        exit?.setAttribute('data-departing', label)
        if (exit?.parentElement) {
          const cause = exit.getAttribute('data-cause')
          if (cause === 'ELIMINATED_VOTE' || cause === 'ELIMINATED_NIGHT')
            playEffect(exit.parentElement, cause === 'ELIMINATED_VOTE' ? 'seal' : 'loss')
        }
      }
      departures.current.clear()
    }
    if (stage.current) return afterLayout(stage.current, show, 810)
  }, [arrangement, v.phase, v.speaker, packed, effects])
  if (v.user === 'broadcast' && v.settings.obsNight && v.meeting && v.actors.length)
    return <Introduction key={v.phase} v={v} tile={tile} />
  return (
    <>
      {revealCheck && v.phase === 'CHECK' && v.inspection && <CheckReveal v={v} />}
      {v.user === 'play' && v.blocked && v.blockedActors.includes(v.me) && (
        <div key={v.phase} ref={settleOverlay} className="blocked-veil" role="status" data-private>
          <div className="block-art">
            <Art role="escort" v={v} seat={0} />
            <Ban />
          </div>
          <strong>Хід заблоковано</strong>
          <span>Спокусниця · ніч {v.nightNumber || v.day}</span>
        </div>
      )}
      {markAt > 0 && selected && !knownRole(v, selected) && canAnnotate(v) && (
        <MarkPicker v={v} seat={markAt} mark={notes[id]} save={markRole} close={() => openMark(0)} />
      )}
      <div ref={stage} {...gestures} className={'stage table-grid' + (packed ? ' focus packed' : '')}>
        <Matrix
          people={ordered}
          phase={v.phase}
          render={tile}
          spotlight={packed}
          standard={v.settings.cardLayout === 'standard'}
          animate={effects}
        />
      </div>
    </>
  )
}
// Never consult the actual target's role here. The sheriff learns only the faction.
function CheckReveal({ v }: { v: View }) {
  const x = v.inspection!
  const role =
    x.result === 'Мафія'
      ? 'mafia'
      : x.result === 'Шериф'
        ? 'sheriff'
        : x.result === 'Маніяк'
          ? 'maniac'
          : undefined
  return (
    <section role="status" className="inspection check-reveal" data-private data-role={role}>
      <span>
        {phases[x.phase]} · №{x.target}
      </span>
      {role ? (
        <Art v={v} role={role} seat={x.target} />
      ) : (
        <div className="unknown-card">
          <CircleHelp />
        </div>
      )}
      <strong>{x.result}</strong>
    </section>
  )
}

function Portrait({ v, seat, role }: { v: View; seat?: number; role: Role }) {
  return (
    <article className="role-portrait" data-role={role} data-private>
      <Art v={v} seat={seat ?? 0} role={role} />
      <strong>
        <SymbolForRole role={role} />
        {roles[role]}
      </strong>
      <span>
        {seat === undefined
          ? '№' + v.actors.join(' · №')
          : '№' + seat + ' · ' + v.players.find((p) => p.seat === seat)?.name}
      </span>
    </article>
  )
}

export function DealReveal({ v, now }: { v: View; now: number }) {
  const cards = v.dealCards?.filter((c) => c.at + dealDisplayMs > now)
  if (!cards?.length || !v.settings.obsNight) return null
  const columns =
    cards.length <= 5 ? cards.length : Math.ceil(cards.length / (cards.length <= 10 ? 2 : 3))
  return (
    <section className="deal-reveal" data-private aria-label="Видані ролі">
      <div
        style={{ gridTemplateColumns: 'repeat(' + columns + ',1fr)' }}
        className={v.settings.effects ? 'animate' : ''}
      >
        {cards.map((c) => (
          <Portrait key={c.seat} v={v} {...c} />
        ))}
      </div>
    </section>
  )
}

function Introduction({ v, tile }: { v: View; tile: (person: Slot) => ReactNode }) {
  const team = v.phase === 'MAFIA'
  const players = v.players.filter((p) => v.actors.includes(p.seat))
  const player = players[0]
  const host = v.players.find((p) => !p.seat)!
  return (
    <div className={'stage introduction' + (v.settings.effects ? ' animate' : '')}>
      {team ? (
        <>
          <Matrix people={players.map((p) => ({ ...p, role: 'mafia' as const }))} render={tile} />
          <Portrait v={v} role="mafia" />
        </>
      ) : (
        <>
          <Matrix people={[player]} render={tile} />
          {player.role && <Portrait v={v} seat={player.seat} role={player.role} />}
        </>
      )}
      <Matrix people={[host]} render={tile} />
    </div>
  )
}
