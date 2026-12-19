import { ArrowRight } from 'lucide-react'
import type { Ballot, View } from '../../shared/model'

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
        {voters && round.automatic?.includes(n) && <small>авто</small>}
      </span>
    ))
  return (
    <div className={details ? 'ballot details' : 'ballot'}>
      <strong>
        {round.revote ? 'Переголосували' : 'Проголосували'} {cast}/{voters.length}
      </strong>
      {rows.map(
        ({ target, from }) =>
          (details || !!from.length) && (
            <div key={target} className="ballot-pair">
              <div>{from.length ? seats(from, true) : '—'}</div>
              <ArrowRight aria-label="за" />
              <div>{seats([target])}</div>
              <b>{from.length}</b>
            </div>
          ),
      )}
      {!!absent.length && (
        <div className="absent">
          Без голосу {seats(absent)}
          {candidates.length > 0 && <span>→ авто за №{candidates.at(-1)}</span>}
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

export function LiveVotes({ v }: { v: View }) {
  const round = liveRound(v)
  return (
    <section aria-live="polite" aria-label="Хто за кого голосує">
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
      <small>Виборці → підозрюваний · кількість голосів</small>
      {rounds
        .map((round, i) => (
          <section key={i}>
            <h3>
              День {round.day} · {round.revote ? 'Переголосування' : 'Голосування'}{' '}
              {live && i === rounds.length - 1 && '· триває'}
            </h3>
            <Round v={v} round={round} details />
          </section>
        ))
        .reverse()}
    </div>
  )
}
