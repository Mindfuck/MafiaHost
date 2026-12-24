import { tr } from './i18n'
import { MinusCircle, ThumbsDown, ThumbsUp } from 'lucide-react'
import { claims, marks, opinions, reactionLabels, roles, type Mark, type Role } from '../../shared/model'

export const descriptions: Record<Role, string> = {
  civil: 'Слухайте промови, висувайте підозрюваних і голосуйте. Знайдіть усю мафію та маніяка.',
  mafia:
    'Узгодьте з Доном та рештою мафії спільну ціль. Можна обрати й свого або, якщо дозволено, пропустити постріл. Змінюйте вибір до підтвердження ведучим.',
  don: 'Разом з мафією обираєте ціль, навіть зі своєї команди. Окремим ходом шукаєте шерифа серед живих або вибулих. Перекреслений щит означає «Не шериф».',
  sheriff:
    'Перевіряйте живих або вибулих на належність до мафії. Перекреслений капелюх означає «Не мафія».',
  doctor:
    'Захищаєте одну людину від обох нападів. Не лікуйте її дві ночі поспіль. Якщо в партії є маніяк, після лікування окремо перевірте живого або вибулого гравця. Пошук не зупиняє напад. Перекреслений значок означає «Не маніяк».',
  maniac:
    'Граєте самостійно. Вночі оберіть одну ціль або «Не вбивати». Лікар може врятувати ціль. Ви перемагаєте, якщо залишилися самі або вдвох із будь-ким, навіть із мафією.',
  escort:
    'Ходите першою. Виберіть гравця, щоб заблокувати всі його дії цієї ночі. Не можна блокувати ту саму людину дві ночі поспіль. Фази гравця залишаються. Ведучий переходить далі без вибору за нього. Інші члени мафії можуть стріляти.',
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
  if (mark)
    return (
      <>
        <SymbolForRole role={mark} />
        {tr(marks[mark])}
      </>
    )
  return tr(reactionLabels[value]) ? <Emoji value={value} /> : null
}
export function Handbook() {
  return (
    <div className="handbook">
      {(Object.keys(roles) as Role[]).map((role) => (
        <div key={role}>
          <SymbolForRole role={role} />
          <div>
            <strong>{tr(roles[role])}</strong>
            <p>{tr(descriptions[role])}</p>
          </div>
        </div>
      ))}
      <small>
        {tr(
          'Сірий гравець, «Скоріше мафія» й «Скоріше мирний» — ваші особисті оцінки. Їх не бачать інші.',
        )}
      </small>
    </div>
  )
}

// Vector reactions render consistently on phones and in a font-free OBS source.
function Emoji({ value }: { value: string }) {
  const up = value === '👍'
  const happy = value === '😂'
  const doubtful = value === '🤨'
  const surprised = value === '😮'
  const ink = '#45241a'
  return (
    <svg
      role="img"
      aria-label={tr(reactionLabels[value])}
      className="emotion-art"
      viewBox="0 0 36 36"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {up || value === '👎' ? (
        <g transform={up ? undefined : 'rotate(180 18 18)'}>
          <path
            d="M10 15c5-4 6-7 7-12 4-2 7 2 5 10h8c3 0 4 2 3 6l-3 10q-1 3-5 3h-8l-7-2Z"
            fill="#ffcb54"
            stroke="#ffe897"
            strokeWidth="1.6"
          />
          <path d="M29 19h4m-5 5h3m-5 5h3" stroke="#cc731e" strokeWidth="1.9" />
          <rect x="2" y="14" width="9" height="19" rx="2.5" fill={up ? '#36dda0' : '#ff6472'} />
          <circle cx="6.5" cy="28" r="1.5" fill="#fff" />
        </g>
      ) : value === '❤️' ? (
        <>
          <path
            d="M18 32C9 26 2 20 2 12 2 3 13 0 18 9 23 0 34 3 34 12c0 8-7 14-16 20Z"
            fill="#fe4c6d"
            stroke="#ff93ae"
            strokeWidth="1.8"
          />
          <path d="M7 13q0-4 4-5" stroke="#fff" strokeWidth="2.5" />
        </>
      ) : value === '🔎' ? (
        <>
          <path d="m21 21 11 11" stroke="#fbb75b" strokeWidth="6" />
          <circle cx="14.5" cy="14.5" r="11" fill="#256f9b" stroke="#a7e5ff" strokeWidth="4" />
          <path d="M9 14q0-4 5-5" stroke="white" strokeWidth="2.4" />
        </>
      ) : value === '❓' ? (
        <>
          <circle cx="18" cy="18" r="16" fill="#f34d61" />
          <path d="M12 13c0-8 13-8 12 0 0 4-6 4-6 9" stroke="white" strokeWidth="4.2" />
          <circle cx="18" cy="28" r="2.3" fill="white" />
        </>
      ) : value === '👏' ? (
        <>
          <path d="M14 27 3 16c-2-3 0-5 3-3L2 9c-2-3 1-5 4-3l11 7 9 9Z" fill="#f39a32" />
          <path
            d="m22 34-9-5-9-9c-2-2 0-5 3-3l5 3-8-9c-1-3 1-4 3-3l10 9L8 6c-1-3 2-4 4-2l11 12-6-9c-1-3 2-4 4-2l8 12-1-6c0-3 3-3 4 0l2 12Z"
            fill="#ffca51"
            stroke="#ffe699"
            strokeWidth="1.4"
          />
          <path d="M26 5l2-3m2 5 4-2M9 31l-3 2M5 27H2" stroke="#8ce8ff" strokeWidth="2" />
        </>
      ) : (
        <>
          <circle cx="18" cy="18" r="16" fill="#ffc742" stroke="#ffe682" strokeWidth="1.5" />
          <g stroke={ink} strokeWidth="2.6">
            {happy ? (
              <path d="M7 15q4-7 8 0m6 0q4-7 8 0" />
            ) : (
              <path d="M12 14v2m12-2v2" strokeWidth="3.8" />
            )}
            {doubtful && <path d="m7 9 9 2m5-3q5-4 8 0M13 26l10-2" />}
            {happy && <path d="M9 21q9 2 18 0c-3 12-15 12-18 0Z" fill={ink} />}
            {surprised && <ellipse cx="18" cy="25" rx="4" ry="5" fill={ink} />}
            {value === '😢' && <path d="M7 11q4 0 7-4m8 0q3 4 7 4M13 27q5-6 10 0" />}
          </g>
          {happy && (
            <path d="M6 15C4 18-1 20 2 24c4 3 7-1 4-9Zm24 0c2 3 7 5 4 9-4 3-7-1-4-9Z" fill="#61d6ff" />
          )}
          {value === '😢' && <path d="M8 17q-7 11 0 11t0-11" fill="#46bbff" />}
        </>
      )}
    </svg>
  )
}
