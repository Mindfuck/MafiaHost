import { CircleHelp, Hand, Meh, MinusCircle, Search, ThumbsDown, ThumbsUp } from 'lucide-react'
import { claims, marks, opinions, reactions, roles, type Mark, type Role } from '../../shared/model'

export const descriptions: Record<Role, string> = {
  civil: 'Слухайте промови, висувайте підозрюваних і голосуйте. Знайдіть усю мафію та маніяка.',
  mafia:
    'Знаєте свою команду. Разом із Доном узгодьте одну ціль на ніч. До підтвердження можна змінити думку.',
  don: 'Керуєте мафією та разом обираєте ціль. Окремим ходом уночі шукаєте шерифа.',
  sheriff: 'Щоночі перевіряйте одного гравця на належність до мафії. Результат бачите тільки ви.',
  doctor: 'Захищаєте одного гравця від нападів. Не можна лікувати ту саму людину дві ночі поспіль.',
  maniac:
    'Граєте самостійно. Щоночі нападаєте на одну людину. Щоб виграти, усуньте мафію та залиште за столом не більше двох гравців разом із вами.',
  escort:
    'Оберіть одного гравця. Його нічну дію буде заблоковано. Інші члени мафії все ще можуть стріляти.',
}
const art = {
  civil: (
    <>
      <path d="M3 6q8 0 13 10Q23 5 28 10l3 3-4 1Q24 26 12 24l-8 4 4-8C4 18 2 14 2 11l9 3Z" />
      <path d="m27 18 2 10m-1-5 3-3m-3 5-3-2" />
      <circle cx="25" cy="11.5" r="1" fill="currentColor" />
    </>
  ),
  mafia: (
    <>
      <path d="M7 13 10 4l6 2 6-2 3 9M2 15h28M8 11h16" />
      <path d="m6 18 9 2-3 4H9Zm20 0-9 2 3 4h3Z" fill="currentColor" />
      <path d="m3 26 5-2 6 6Zm26 0-5-2-6 6Z" />
    </>
  ),
  don: (
    <>
      <path d="M8 20 6 3Q16 0 26 3l-2 17M2 20q14 4 28 0M8 15h16" />
      <path d="m9 24 7 3 7-3v6l-7-3-7 3Z" fill="currentColor" />
      <path d="m10 6 1 6" />
    </>
  ),
  sheriff: (
    <>
      <path d="M16 2 28 7v8q0 9-12 15Q4 24 4 15V7Z" />
      <path d="m16 8 2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1Z" fill="currentColor" />
    </>
  ),
  doctor: (
    <>
      <rect x="2" y="9" width="28" height="19" rx="4" />
      <path d="M10 9V4h12v5" />
      <path d="M14 13h4v4h4v3h-4v4h-4v-4h-4v-3h4Z" fill="currentColor" />
    </>
  ),
  maniac: (
    <>
      <path d="M2 29Q3 19 16 10l6 6L10 27Z" />
      <path d="m15 9 2-2 2 1 7-6q5-1 4 4l-7 7 1 2-2 2Z" fill="currentColor" />
      <path d="m25 21-3 5a3 3 0 1 0 6 0Z" />
    </>
  ),
  escort: (
    <>
      <path d="M8 6q8-8 16 0M5 6q9 0 15 10M27 6Q18 6 12 16M5 6q0 14 11 14T27 6M16 20v10M16 28Q4 28 3 21q9-1 13 7Zm0-2q4-6 12-5-3 7-12 5Z" />
    </>
  ),
}
export function SymbolForRole({ role }: { role: Mark }) {
  const cls = 'role-icon ' + role
  if (role === 'trusted') return <ThumbsUp className={cls} />
  if (role === 'suspicious') return <ThumbsDown className={cls} />
  if (role === 'unsure') return <MinusCircle className={cls} />
  return (
    <svg
      viewBox="0 0 32 32"
      stroke="currentColor"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cls}
    >
      {art[role]}
    </svg>
  )
}
export function Reaction({ value }: { value: string }) {
  const mark =
    (Object.keys(roles) as Role[])[claims.indexOf(value)] ??
    (Object.keys(opinions) as Mark[]).find((k) => marks[k] === value)
  const Icon = [ThumbsUp, Meh, Search, Hand, CircleHelp][reactions.indexOf(value)]
  if (mark)
    return (
      <>
        <SymbolForRole role={mark} />
        {marks[mark]}
      </>
    )
  return Icon ? <Icon aria-label={value} /> : null
}
export function Handbook() {
  return (
    <div className="handbook">
      {(Object.keys(roles) as Role[]).map((role) => (
        <div key={role}>
          <SymbolForRole role={role} />
          <div>
            <strong>{roles[role]}</strong>
            <p>{descriptions[role]}</p>
          </div>
        </div>
      ))}
      <small>
        Сірий гравець, «Скоріше мафія» й «Скоріше мирний» — ваші особисті оцінки. Їх не бачать інші.
      </small>
    </div>
  )
}
