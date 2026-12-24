import { tr, gameText } from './i18n'
import { useState } from 'react'
import {
  Crown,
  Crosshair,
  Flag,
  Gavel,
  HeartPulse,
  Moon,
  RotateCcw,
  Shield,
  Star,
  Sun,
  Trophy,
  UserRoundMinus,
  Vote,
  X,
} from 'lucide-react'
import {
  alive,
  finalStatuses,
  roles,
  statuses,
  type Act,
  type Entry,
  type View,
} from '../../shared/model'
import { SymbolForRole } from './Insignia'
import { Art } from './Grid'

function Moment({ v, entry }: { v: View; entry: Entry }) {
  const h = entry.highlight
  if (!h) return null
  const seat = (n: number) => (n ? '№' + n : tr('Ведучий'))
  switch (h.kind) {
    case 'nominate':
      return (
        <li>
          <Flag />
          {tr('Підозра · ')}
          {seat(h.actor)} → №{h.target}
        </li>
      )
    case 'withdraw':
      return (
        <li>
          <X />
          {tr('Знято підозру з №')}
          {h.target}
        </li>
      )
    case 'status': {
      const Icon =
        h.status === 'ELIMINATED_NIGHT'
          ? Crosshair
          : h.status === 'ELIMINATED_VOTE'
            ? Gavel
            : h.status === 'ALIVE'
              ? HeartPulse
              : UserRoundMinus
      return (
        <li className="recap-status">
          <Icon />
          {gameText(entry.text)}
        </li>
      )
    }
    case 'ballot': {
      const ballot = v.ballots?.[h.index]
      if (!ballot) return null
      const counts = ballot.candidates
        .map((n) => ({ n, count: ballot.voters.filter((w) => ballot.votes[w] === n).length }))
        .sort((a, b) => b.count - a.count)
      return (
        <li className="recap-vote">
          <Vote />
          <div>
            {ballot.revote ? tr('Переголосування') : tr('Голосування')}
            {counts.map(({ n, count }) => (
              <div key={n}>
                <span>№{n}</span>
                <meter value={count} min={0} max={ballot.voters.length || 1} />
                <b>{count}</b>
              </div>
            ))}
          </div>
        </li>
      )
    }
    case 'restore':
      return (
        <li>
          <RotateCcw />
          {gameText(entry.text)}
        </li>
      )
    case 'peace':
      return (
        <li>
          <HeartPulse />
          {gameText(entry.text)}
        </li>
      )
    case 'verdict':
      return (
        <li>
          <Shield />
          {gameText(entry.text)}
        </li>
      )
  }
}

export function MvpBallot({ v, act }: { v: View; act: Act }) {
  const [choice, choose] = useState(0)
  const poll = v.mvpBallot
  if (!poll) return null
  return (
    <section className="mvp-ballot" data-private>
      <p>
        {poll.round > 1
          ? tr('Нічия · тур ') + poll.round + tr('. Виберіть одного з лідерів.')
          : tr('Хто найкраще зіграв у цій партії? Голосують усі гравці й ведучий.')}
      </p>
      <div>
        {poll.candidates.map((n) => {
          const player = v.players.find((p) => p.seat === n)!
          const selected = (poll.voted ?? choice) === n
          return (
            <button
              key={n}
              aria-pressed={selected}
              aria-label={'MVP · №' + n}
              disabled={n === v.me || !!poll.voted}
              onClick={() => choose(n)}
            >
              <b>№{n}</b>
              <span>
                {player.name}
                {n === v.me ? tr(' (ви)') : ''}
              </span>
              {selected && <Star />}
            </button>
          )
        })}
      </div>
      {poll.voted ? (
        <strong>
          {tr('Ваш голос за №')}
          {poll.voted}
          {tr(' зараховано')}
        </strong>
      ) : (
        <button
          className="primary"
          disabled={!choice}
          onClick={() => act('mvp', { target: choice, value: poll.round })}
        >
          {choice ? tr('Проголосувати за №') + choice : tr('Оберіть гравця')}
        </button>
      )}
      <small>
        {tr('Голосів · ')}
        {poll.cast}
        {tr(' з ')}
        {poll.total}
        {tr('. Кожен має один таємний голос у турі.')}
      </small>
      {poll.canClose && (
        <button
          onClick={() => {
            if (
              window.confirm(
                tr('Усі присутні проголосували. Завершити тур без голосів тих, хто не в мережі?'),
              )
            )
              act('closeMvp', { value: poll.round })
          }}
        >
          {tr('Завершити без відсутніх')}
        </button>
      )}
    </section>
  )
}
export function MvpAnnouncement({ v, now }: { v: View; now: number }) {
  const result = v.mvpResult
  if (!result || now >= result.at + 8000) return null
  const winner = v.players.find((p) => p.seat === v.mvp)
  if (!winner) return null
  return (
    <section className="mvp-result" role="status" data-private>
      <div>
        <Trophy />
        {tr(' MVP партії')}
      </div>
      <strong>
        №{winner.seat} · {winner.name}
      </strong>
      <span>
        {tr('Голосів · ')}
        {result.count}
        {tr(' з ')}
        {result.total}
      </span>
    </section>
  )
}
export function Summary({ v }: { v: View }) {
  const rounds: { label: string; night: boolean; events: Entry[] }[] = []
  for (const entry of v.log) {
    if (!entry.highlight) continue
    const night = entry.phase === 'WAKE'
    const label = night ? tr('Ніч ') + (entry.night ?? entry.day) : tr('День ') + entry.day
    if (rounds.at(-1)?.label !== label) rounds.push({ label, night, events: [] })
    rounds.at(-1)!.events.push(entry)
  }
  const players = v.players.filter((p) => p.seat)
  return (
    <section className="summary" data-private>
      <header>
        <Trophy />
        <h1>{tr(v.winner ?? '')}</h1>
      </header>
      <div className="recap">
        <section>
          <h2>
            <Crown />
            {tr(' Склад столу')}
          </h2>
          {players.map((p) => (
            <div key={p.seat} className="recap-player" data-role={p.role}>
              <Art seat={p.seat} role={p.role} v={v} />
              <div>
                <b>
                  №{p.seat} · {p.name}
                </b>
                <div>
                  {p.role && (
                    <strong>
                      <SymbolForRole role={p.role} />
                      {tr(roles[p.role])}
                    </strong>
                  )}
                  {!alive(p) && <small>{tr(statuses[p.status])}</small>}
                </div>
              </div>
              {v.mvp === p.seat && (
                <strong className="recap-mvp">
                  <Star /> MVP
                </strong>
              )}
            </div>
          ))}
        </section>
        {rounds.length > 0 && (
          <section className="timeline">
            <h2>{tr('Перебіг партії')}</h2>
            {rounds.map(({ label, night, events }, i) => (
              <section key={i} className={night ? 'after-dark' : ''}>
                <h3>
                  {night ? <Moon /> : <Sun />}
                  {label}
                </h3>
                <ul>
                  {events.map((entry, j) => (
                    <Moment v={v} entry={entry} key={j} />
                  ))}
                </ul>
              </section>
            ))}
          </section>
        )}
      </div>
    </section>
  )
}

// The broadcast has a fixed 1920 × 1080 layout, including when rendered in 4K.
// Two columns of at most eight players keep the entire roster on air.
export function BroadcastStats({ v }: { v: View }) {
  const players = v.players.filter((p) => p.seat)
  const counts = [
    [Sun, tr('День'), v.day],
    [Moon, tr('Ночей'), v.nightNumber ?? 0],
    [Vote, tr('Голосувань'), v.ballots?.length ?? 0],
    [HeartPulse, tr('Вижили'), players.filter(alive).length + ' / ' + players.length],
  ] as const
  return (
    <section className="air-stats" aria-label={tr('Статистика партії')} data-private>
      <div>
        <h1>
          <Trophy />
          {tr(v.winner ?? '')}
        </h1>
        <dl>
          {counts.map(([Icon, label, value]) => (
            <div key={label}>
              <dt>
                <Icon />
                {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <ol style={{ gridTemplateRows: 'repeat(' + Math.ceil(players.length / 2) + ', auto)' }}>
          {players.map((p) => (
            <li key={p.seat} data-role={p.role}>
              <Art seat={p.seat} role={p.role} v={v} />
              <b>№{p.seat}</b>
              <div>
                <strong>{p.name}</strong>
                {p.role && (
                  <span>
                    <SymbolForRole role={p.role} />
                    {tr(roles[p.role])}
                  </span>
                )}
              </div>
              {p.seat === v.mvp && (
                <em>
                  <Star />
                  MVP
                </em>
              )}
              <small data-status={p.status}>{tr(finalStatuses[p.status])}</small>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
