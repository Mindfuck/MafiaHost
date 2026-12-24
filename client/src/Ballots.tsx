import { tr, gameText } from './i18n'
import { useEffect, useState } from 'react'
import { ArrowRight, Vote, X } from 'lucide-react'
import type { Act, Ballot, View } from '../../shared/model'

function Round({ v, round, details }: { v: View; round: Ballot; details: boolean }) {
  const { candidates, voters, votes } = round
  const cast = Object.keys(votes).length
  const rows = candidates
    .map((target) => ({
      target,
      from: voters.filter((n) => votes[n] === target),
    }))
    .sort((a, b) => b.from.length - a.from.length)
  const absent = voters.filter((n) => !votes[n])
  const name = (n: number) => v.players.find((p) => p.seat === n)?.name
  const seats = (list: number[], voters = false) =>
    list.map((n) => (
      <span key={n} className={n === v.me ? 'own-vote' : ''}>
        №{n}
        {details && <span data-private> {name(n)}</span>}
        {voters && round.automatic?.includes(n) && <small>{tr('авто')}</small>}
      </span>
    ))
  return (
    <div
      data-dense={
        (details && (candidates.length > 7 || (voters.length > 10 && candidates.length > 4))) ||
        undefined
      }
      className={details ? 'ballot details' : 'ballot'}
    >
      <strong>
        {round.revote ? tr('Переголосували') : tr('Проголосували')} {cast}/{voters.length}
      </strong>
      {details && (
        <div className="vote-key">
          <span>{tr('Хто голосував')}</span>
          <span>{tr('За кого')}</span>
          <span>{tr('Голоси')}</span>
        </div>
      )}
      {rows.map(
        ({ target, from }) =>
          (details || v.phase === 'RESULTS' || !!from.length) && (
            <div
              key={target}
              className={
                'ballot-pair' +
                (from.length > 0 && from.length === rows[0].from.length ? ' leading' : '')
              }
            >
              <div>{from.length ? seats(from, true) : '—'}</div>
              <ArrowRight aria-label={tr('за')} />
              <div>{seats([target])}</div>
              <b aria-label={tr('Голосів · ') + from.length}>{from.length}</b>
            </div>
          ),
      )}
      {!!absent.length && (
        <div className="absent">
          {tr('Без голосу ')}
          {seats(absent)}
          {candidates.length > 0 && (
            <span>
              {tr('→ авто за №')}
              {candidates.at(-1)}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function liveRound(v: View): Ballot {
  return {
    day: v.day,
    revote: !!v.duel.length,
    voters: v.actors,
    votes: v.votes,
    candidates: v.nominees,
  }
}

export function LiveVotes({ v, seconds, act }: { v: View; seconds: number; act: Act }) {
  // The broadcast shows live choices on the tiles and the results in a modal.
  if (v.user === 'broadcast' && (v.phase === 'DECIDE' || v.phase === 'VOTE')) return null
  if (v.phase === 'DECIDE')
    return (
      <section className="verdict" role="status">
        {v.nominees.length > 1 ? (
          <>
            <b>{v.nominees.map((n) => '№' + n).join(' · ')}</b>
            <span>
              {v.settings.sequential
                ? tr('Голосуємо по черзі, по ') +
                  v.settings.candidateSeconds +
                  tr(' с на кожного. У вас один голос.')
                : tr('Визначтеся перед стартом. Ведучий запустить голосування на ') +
                  v.settings.voteSeconds +
                  tr(' с.')}
            </span>
            <span>
              {tr('Без вибору → №')}
              {v.nominees.at(-1)}
            </span>
          </>
        ) : (
          tr('Для голосування потрібно щонайменше двоє підозрюваних.')
        )}
      </section>
    )
  if (v.phase === 'RESULTS' || v.phase === 'FAREWELL') {
    return v.outcome?.ballot === undefined ? null : <Results v={v} act={act} />
  }
  if (v.phase !== 'VOTE') return null
  const round = liveRound(v)
  return (
    <section aria-live="polite" aria-label={tr('Хто за кого голосує')}>
      {v.voteQueue?.length ? (
        <div className="vote-current">
          <b>
            {tr('Голосуємо за №')}
            {v.voteQueue[0]}
          </b>
          <span>
            {v.nominees.indexOf(v.voteQueue[0]) + 1}
            {tr(' з ')}
            {v.nominees.length}
          </span>
          {v.voteQueue.length > 1 && (
            <span>
              {tr('Далі №')}
              {v.voteQueue[1]}
            </span>
          )}
        </div>
      ) : null}
      <progress
        className="vote-time"
        aria-label={tr('Залишилось секунд')}
        value={seconds}
        max={v.timer.seconds}
      />
      <Round v={v} round={round} details={false} />
    </section>
  )
}

export function BallotHistory({ v }: { v: View }) {
  const rounds = [...(v.ballots ?? [])]
  const live = v.phase === 'VOTE'
  if (live) rounds.push(liveRound(v))
  return (
    <div className="ballot-history">
      <small>{tr('Виборці → підозрюваний · кількість голосів')}</small>
      {rounds
        .map((round, i) => (
          <section key={i}>
            <h3>
              {tr('День ')}
              {round.day} · {round.revote ? tr('Переголосування') : tr('Голосування')}{' '}
              {live && i === rounds.length - 1 && tr('· триває')}
            </h3>
            <Round v={v} round={round} details />
          </section>
        ))
        .reverse()}
    </div>
  )
}

function Results({ v, act }: { v: View; act: Act }) {
  const [localOpen, setLocalOpen] = useState(!v.resultsHidden)
  const open = v.user === 'play' ? localOpen : !v.resultsHidden
  function setOpen(value: boolean) {
    if (v.user === 'host') act('resultsVisible', { value })
    else setLocalOpen(value)
  }
  const obs = v.user === 'broadcast'
  const index = v.outcome?.ballot
  const result = index === undefined ? undefined : v.ballots?.[index]
  const title = result?.revote ? tr('Результати переголосування') : tr('Результати голосування')
  useEffect(() => {
    if (obs || !open) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [obs, open, act])
  if (obs && !open) return null
  if (!open)
    return (
      <button className="reopen-result" onClick={() => setOpen(true)}>
        <Vote />
        {title} · {gameText(v.outcome?.message ?? '')}
      </button>
    )
  return (
    <div className="cover result-cover" onClick={() => !obs && setOpen(false)}>
      <section
        className={'vote-sheet results ' + (v.settings.effects ? 'animate' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-private
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <small>
            <Vote />
            {tr(' День ')}
            {v.day} · {title}
          </small>
          <h2>{gameText(v.outcome?.message ?? '')}</h2>
          {!obs && (
            <button aria-label={tr('Закрити результати')} onClick={() => setOpen(false)} autoFocus>
              <X />
            </button>
          )}
        </header>
        {result && <Round v={v} round={result} details />}
        {!obs && (
          <button className="result-dismiss" onClick={() => setOpen(false)}>
            {tr('Повернутись до столу')}
          </button>
        )}
      </section>
    </div>
  )
}
