import { tr, sceneLink, useLanguage } from './i18n'
import { api } from './setupApi'
import { HostAccess } from './HostAccess'
import { TunnelGuide } from './TunnelGuide'
import { IssuesLink } from './IssuesLink'
import { rules } from './rules'
import { Select } from './Select'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Download,
  ArrowLeft,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  Globe,
  Info,
  Monitor,
  Power,
  Radio,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Users,
  Video,
  QrCode,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react'
import { SceneSettings } from './Scene'
import { QRCodeSVG } from 'qrcode.react'
import { Brand, Language, Modal } from './main'
import {
  modes,
  scenes,
  tiePolicies,
  phases,
  presets,
  customFormat,
  chooseFormat,
  matchFormat,
  preset,
  qualities,
  fullHD,
  roles,
  type Health,
  type UpdateInfo,
  type Network,
  type Settings,
  type Links,
} from '../../shared/model'
function Updates({ lock }: { lock: (v: boolean) => void }) {
  const [info, setInfo] = useState<UpdateInfo>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const active = !!info && info.status !== 'idle'

  async function refresh(manual = false, install = false) {
    setBusy(true)
    setError('')
    try {
      let next: UpdateInfo = await api(
        'update' + (manual ? '?check=1' : install || active ? '?state=1' : ''),
      )
      if (install && info?.tag === next.tag && next.available && next.status === 'idle') {
        if (
          window.confirm(
            tr('Оновити «Мафію» до ') +
              next.tag +
              tr('?\nАктивних підключень — ') +
              next.connected +
              tr(
                '. Перезапуск від’єднає всіх учасників. Незбережені зміни в майстрі буде втрачено. Адреса тунелю може змінитися.',
              ),
          )
        ) {
          next = await api('update', { tag: next.tag })
        }
      }
      if (active && next.current !== info.current) {
        location.reload()
        return
      }
      if (info?.status === 'restarting' && next.status === 'idle')
        setError(tr('Залишилася попередня версія. Перевірте журнал запуску.'))
      setInfo(next)
      lock(next.status !== 'idle')
      setRetry(0)
    } catch (e) {
      setRetry((value) => value + 1)
      if (!active) setError(install ? (e as Error).message : tr('Не вдалося зв’язатися з сервером.'))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (busy) return
    if (!info && !retry) {
      void refresh()
      return
    }
    const timer = setTimeout(() => void refresh(), active ? 1000 : 30 * 60 * 1000)
    return () => clearTimeout(timer)
  }, [busy, info, retry])

  const labels = {
    checking: tr('Перевіряємо реліз…'),
    downloading: tr('Завантаження · ') + (info?.progress || 0) + '%',
    preparing: tr('Перевіряємо й розпаковуємо архів…'),
    restarting: tr('Перезапускаємо сервер…'),
    idle: '',
  }
  const note = error || info?.message
  return (
    <section className="box updates" aria-label={tr('Оновлення гри')}>
      <div className="row between wrapline">
        <div aria-live="polite">
          <strong>
            {tr('Мафія ')}
            {info && 'v' + info.current}
          </strong>
          {active ? (
            <small>{labels[info.status]}</small>
          ) : info?.available ? (
            <small className="good">
              {tr('Доступна версія ')}
              {info.tag}
            </small>
          ) : (
            !note && (
              <small>{busy ? tr('Перевіряємо GitHub…') : tr('Установлено актуальну версію')}</small>
            )
          )}
        </div>
        {!active && (
          <div className="row wrapline">
            <button className="small" disabled={busy} onClick={() => void refresh(true)}>
              <RefreshCw className={busy ? 'spin' : ''} />
              {tr('Перевірити оновлення')}
            </button>
            {info?.available && info.portable && info.verified && (
              <button
                className="small primary"
                disabled={busy}
                onClick={() => void refresh(false, true)}
              >
                <Download />
                {tr('Завантажити й оновити')}
              </button>
            )}
          </div>
        )}
      </div>
      {active && info.status === 'downloading' && (
        <progress aria-label={tr('Завантаження')} max={100} value={info.progress} />
      )}
      {active && retry > 35 && (
        <p className="warn">
          {tr('Немає зв’язку. Відкрийте майстер із меню «Мафія» або запустіть програму повторно.')}
        </p>
      )}
      {note && (
        <p className="warn" role="status">
          {tr(note!)}
        </p>
      )}
      {!active && info?.available && (
        <>
          {(!info.portable || !info.verified) && (
            <p>
              {tr('Для цієї інсталяції доступне ручне оновлення.')}{' '}
              <a
                href={'https://github.com/Mindfuck/MafiaHost/releases/tag/' + info.tag}
                target="_blank"
                rel="noreferrer"
              >
                {tr('Відкрити реліз на GitHub')}
              </a>
            </p>
          )}
          {info.notes && (
            <details>
              <summary>
                {tr('Що нового у ')}
                {info.tag}
                <ChevronDown />
              </summary>
              <div>{info.notes}</div>
            </details>
          )}
        </>
      )}
    </section>
  )
}

const steps = ['Система', 'Налаштування гри', 'Посилання']
function Help({
  port,
  height,
  media,
}: {
  port?: number
  height: Settings['obsHeight']
  media?: Health['mediaPorts']
}) {
  return (
    <article>
      <h3>{tr('1. Запуск')}</h3>
      <p>
        {tr(
          'Відкрийте MafiaHost.app на Mac, MafiaHost.exe на Windows або MafiaHost на Linux. Дозвольте LiveKit доступ у брандмауері. Дочекайтеся зелених індикаторів і перевірте камеру з іншої мережі. Для прямого зв’язку потрібен доступ до UDP ',
        )}
        {media?.udp ?? 7882}
        {tr(' або TCP ')}
        {media?.tcp ?? 7881}
        {tr(
          '. HTTPS-тунель передає сайт і сигналізацію. На Mac перевірте дозвіл на локальну мережу для застосунку й браузера та вхідні з’єднання LiveKit. Якщо лобі відкрилось, а медіа немає, натисніть «Перевірити з’єднання» у верхній панелі.',
        )}
      </p>
      <h3>{tr('2. Постійна адреса гри')}</h3>
      <TunnelGuide port={port} />
      <h3>3. TURN</h3>
      <p>
        {tr(
          'Якщо гостям заважає NAT, додайте URL, логін і пароль від coturn або провайдера. Використовуйте тимчасові облікові дані, доступні учасникам. За закритого входу до самого LiveKit розмістіть його на доступному VPS.',
        )}
      </p>
      <h3>4. OBS Studio</h3>
      <p>
        {tr('Додайте джерело «Браузер», вставте приватне посилання сцени, задайте ')}
        {scenes[height]} × {height}{' '}
        {tr('і 60 FPS. Увімкніть «Керувати аудіо через OBS». Надсилайте гостям лише перше посилання.')}
      </p>
      <h3>{tr('5. Віддалений пульт')}</h3>
      <p>
        {tr(
          'У запрошеннях або налаштуваннях локального пульта створіть приватне посилання й передайте його лише ведучому. Коли він увійде, ваш пульт відключиться. Натисніть «Повернути пульт собі» у своїй вкладці або в майстрі цієї кімнати. Посилання одразу втратить чинність.',
        )}
      </p>
      <h3>{tr('6. Власне оформлення')}</h3>
      <p>
        {tr(
          'Додайте тему з атласом roles.png у client/dist/assets/themes. У грі є денний та нічний джаз Джона Бартманна (CC0). Для власного супроводу розмістіть файли в assets/music та assets/sfx. Докладні назви файлів зазначені в README.',
        )}
      </p>
    </article>
  )
}
function probeTurn(n: Network) {
  return new Promise<boolean>((resolve) => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: n.turn, username: n.username, credential: n.password }],
      iceTransportPolicy: 'relay',
    })
    const done = (v: boolean) => {
      clearTimeout(t)
      pc.close()
      resolve(v)
    }
    const t = setTimeout(() => done(false), 7000)
    pc.onicecandidate = (e) => {
      if (e.candidate?.type === 'relay') done(true)
      else if (!e.candidate) done(false)
    }
    pc.createDataChannel('check')
    pc.createOffer()
      .then((s) => pc.setLocalDescription(s))
      .catch(() => done(false))
  })
}
function Hint({ text }: { text: string }) {
  return (
    <button
      type="button"
      className="rule-hint"
      aria-label={text}
      onClick={(e) => e.currentTarget.focus()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.blur()
      }}
    >
      <Info />
      <span role="tooltip">{text}</span>
    </button>
  )
}
export default function Setup() {
  const locale = useLanguage()
  const [step, go] = useState(0),
    [h, health] = useState<Health>(),
    [s, set] = useState(preset()),
    [n, net] = useState<Network>()
  const [err, error] = useState(''),
    [running, loading] = useState(false),
    [installing, lock] = useState(false),
    [dialog, show] = useState(''),
    [links, link] = useState<Links>(),
    [copied, copy] = useState(''),
    [turn, test] = useState(''),
    [turnOK, setTurnOK] = useState(false),
    [started, begin] = useState(Date.now()),
    [now, tick] = useState(Date.now()),
    [expanded, expand] = useState(false)
  useEffect(() => {
    if (dialog && links && ![links.play, links.host, sceneLink(links.broadcast)].includes(dialog))
      show('')
    copy('')
  }, [links?.play, links?.host])
  const [restore, setRestore] = useState(false)
  const custom = useRef<Settings | undefined>(undefined)
  function selectFormat(index: number) {
    if (s.preset === customFormat) custom.current = s
    set(chooseFormat(s, index, custom.current))
  }
  const busy = running || installing
  const update = (v: Partial<Settings>) => set(matchFormat({ ...s, ...v }))
  async function run(fn: () => Promise<void>) {
    loading(true)
    error('')
    try {
      await fn()
    } catch (e) {
      error((e as Error).message)
    } finally {
      loading(false)
    }
  }
  async function refresh(init = false) {
    const value: Health = await api('setup')
    health(value)
    if (init) {
      net(value.network)
      set(value.settings)
    }
    if (value.network.turn) {
      setTurnOK(false)
      test(tr('Перевіряємо підключення до TURN…'))
      const ok = await probeTurn(value.network).catch(() => false)
      setTurnOK(ok)
      test(
        ok
          ? tr('TURN готовий до ретрансляції')
          : tr(
              'TURN недоступний. Перевірте адресу й пароль або приберіть необов’язкові параметри TURN.',
            ),
      )
    } else {
      test('')
      setTurnOK(true)
    }
  }
  const local = h?.tunnelState === 'local'
  const ready = !!h?.live && (local || h.public) && turnOK && !err
  const elapsed = Math.max(0, Math.floor((now - started) / 1000))
  const waitingDNS = !h?.public && h?.tunnelState !== 'stopped' && h?.url?.endsWith('.trycloudflare.com')
  const delayed = h?.tunnelState === 'late' || h?.tunnelState === 'stopped'
  useEffect(() => {
    void run(() => refresh(true))
  }, [])
  useEffect(() => {
    if (step || ready) return
    const id = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [step, ready])
  useEffect(() => {
    if (step || busy || ready) return
    const t = setTimeout(() => void run(() => refresh(!h)), delayed ? 8000 : 3500)
    return () => clearTimeout(t)
  }, [h, busy, step, ready, delayed])
  const settings = Object.keys(s.roles) as (keyof Settings['roles'])[]
  const civilians = s.seats - Object.values(s.roles).reduce((a, b) => a + b, 0)
  const validTime =
    s.sequential || (Number.isInteger(s.voteSeconds) && s.voteSeconds >= 1 && s.voteSeconds <= 120)
  const validRoles =
    civilians >= 0 && s.roles.mafia + s.roles.don >= 1 && 2 * (s.roles.mafia + s.roles.don) < s.seats
  const valid = validRoles && validTime
  function next() {
    if (step === 1)
      void run(async () => {
        link(await api('create', { ...s, restore }))
        go(2)
      })
    else if (step === 2 && links) location.href = links.host
    else go(step + 1)
  }
  function navigate(i: number) {
    error('')
    if (i === 0) void run(() => refresh())
    go(i)
  }
  const option = (k: keyof typeof rules) => (
    <div className="row rule-option" key={k}>
      <label className="row">
        <input type="checkbox" checked={s[k]} onChange={() => update({ [k]: !s[k] })} />
        {tr(rules[k][0])}
      </label>
      <Hint text={tr(rules[k][1])} />
    </div>
  )
  const numberInput = (
    field: 'seats' | 'fouls' | 'speech' | 'selfHealLimit' | 'voteSeconds',
    label: string,
    min: number,
    max: number,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        placeholder={min === 0 ? '0' : undefined}
        value={s[field] || ''}
        onChange={(e) => update({ [field]: Number(e.target.value) })}
      />
    </label>
  )
  const topics = [
    {
      icon: Server,
      title: tr('Ігровий сервер'),
      sub: h ? tr('Локальний порт ') + h.port : tr('Локальне підключення'),
      ok: !!h,
      status: tr('Працює'),
      bad: err ? tr('Недоступний') : tr('Підключаємося…'),
    },
    {
      icon: Video,
      title: tr('Медіасервер LiveKit'),
      sub: h?.mediaPorts
        ? tr('Медіасервер · UDP ') + h.mediaPorts.udp + ' · TCP ' + h.mediaPorts.tcp
        : tr('Відео та звук у реальному часі'),
      ok: h?.live,
      status: tr('Підключено'),
      bad: elapsed < 90 ? tr('Запускається…') : tr('Перевірте LiveKit'),
    },
    {
      icon: Globe,
      title: tr('Публічний HTTPS-тунель'),
      sub: local ? tr('Публічне посилання не потрібне') : h?.url || 'Cloudflare Tunnel',
      ok: local || h?.public,
      status: local ? tr('Локальна гра') : tr('Активний'),
      bad:
        h?.tunnelState === 'stopped'
          ? tr('Зупинено')
          : waitingDNS
            ? tr('Перевіряємо DNS і HTTPS…')
            : delayed
              ? tr('Триває довше')
              : h?.url
                ? tr('Перевіряємо HTTPS…')
                : tr('Створюємо тунель…'),
    },
  ]
  if (dialog === 'stopped')
    return (
      <div className="center">
        <Brand />
        <h2>{tr('Сервер зупинено')}</h2>
        <p>{tr('Можете закрити вкладку.')}</p>
      </div>
    )
  return (
    <div className="setup">
      <header>
        <div className="wrap row between">
          <Brand />
          <div className="row">
            <Language />
            <button className="ghost" onClick={() => show('help')}>
              <CircleHelp />
              {tr('Допомога')}
            </button>
            <button
              className="stop"
              disabled={installing}
              title={tr('Зупинити сервер')}
              onClick={() => show('stop')}
            >
              <Power />
              <span>{tr('Зупинити сервер')}</span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <section className="hero">
          <div className="eyebrow">
            <span />
            {tr(' СТУДІЯ ВЕДУЧОГО')}
          </div>
          <h1>{tr('Майстер запуску')}</h1>
          <p>{tr('Підготуйте кімнату для гри в Мафію наживо')}</p>
        </section>
        <nav>
          {steps.map((x, i) => (
            <button
              key={x}
              disabled={busy || i > step}
              className={i === step ? 'here' : step > i ? 'done' : ''}
              onClick={() => navigate(i)}
            >
              <b>{step > i ? <Check /> : i + 1}</b>
              <span>{tr(x)}</span>
            </button>
          ))}
        </nav>
        {step === 0 && (
          <>
            {h && <Updates lock={lock} />}
            <a className="noir-sample" href="/setup?preview=noir" target="_blank" rel="noreferrer">
              <strong>{tr('Перегляд анімацій')}</strong>
              <small>{tr('Спробувати без камери та гравців ↗')}</small>
            </a>
            <section className="box diagnostic">
              <div className="row between title">
                <h2>{tr('Стан системи')}</h2>
                <button className="small" disabled={busy} onClick={() => run(() => refresh())}>
                  <RefreshCw className={busy ? 'spin' : ''} />
                  {tr('Перевірити ще раз')}
                </button>
              </div>
              {topics.map(({ title, icon: Icon, sub, ok, status, bad }) => (
                <div key={title} className="row service">
                  <div className="symbol">
                    <Icon />
                  </div>
                  <div className="stretch">
                    <strong>{title}</strong>
                    <small>{sub}</small>
                  </div>
                  <span className={'status ' + (ok ? 'good' : 'warn')}>
                    {!ok && (!delayed || waitingDNS) && !err ? <RefreshCw className="spin" /> : <i />}
                    {ok ? status : bad}
                  </span>
                </div>
              ))}
              {!ready && (
                <p className="check-wait" role="status">
                  {elapsed}
                  {tr(' с ·')}{' '}
                  {waitingDNS
                    ? tr(
                        'Тимчасову адресу вже отримано. Оновлення DNS і запуск HTTPS можуть тривати кілька хвилин. Перевіряємо автоматично. Не створюйте тунель повторно, бо для нової адреси доведеться чекати знову.',
                      )
                    : h && !local && !h.public
                      ? tr(
                          'Створення тунелю та перевірка HTTPS можуть зайняти кілька хвилин. Зачекайте, перевірка повторюється автоматично.',
                        )
                      : tr('Перевіряємо служби. Перехід відкриється, коли вони будуть готові.')}
                </p>
              )}
            </section>
            <details open={expanded} onToggle={(e) => expand(e.currentTarget.open)} className="box net">
              <summary>
                <SlidersHorizontal />
                {tr('Власний домен і TURN')}
                <span className="optional">{tr('Опційно')}</span>
                <ChevronDown className="end" />
              </summary>
              {h?.tunnel && (
                <details className="pad">
                  <summary>{tr('Як створити постійний тунель і підключити домен')}</summary>
                  <TunnelGuide port={h.port} />
                </details>
              )}
              {n && (
                <div className="pad">
                  <p>
                    {h?.localOnly
                      ? tr(
                          'У локальному режимі тунель вимкнено. Для публічної гри перезапустіть без LOCAL_ONLY=1.',
                        )
                      : h?.tunnel
                        ? tr('Налаштуйте тунель на http://127.0.0.1:') + h.port
                        : tr('Для керування тунелем додайте cloudflared у bin/ і перезапустіть сервер.')}
                  </p>
                  <div className="fields">
                    {(['domain', 'token', 'turn', 'username', 'password'] as const).map((f, i) => (
                      <label key={f}>
                        {
                          [
                            tr('Домен Cloudflare'),
                            tr('Токен тунелю'),
                            'TURN URL',
                            tr('Логін TURN'),
                            tr('Пароль TURN'),
                          ][i]
                        }
                        <input
                          disabled={i < 2 && !h?.tunnel}
                          placeholder={
                            ['game.example.org', '••••••••', 'turn:relay.example.com:3478'][i]
                          }
                          type={i === 1 || i === 4 ? 'password' : 'text'}
                          autoComplete="off"
                          value={n[f]}
                          onChange={(e) => net({ ...n, [f]: e.target.value.trim() })}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="row wrapline">
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          begin(Date.now())
                          await api('network', n)
                          await refresh()
                        })
                      }
                    >
                      {tr('Зберегти та перевірити')}
                    </button>
                    {h?.tunnel && (
                      <button
                        onClick={() =>
                          run(async () => {
                            begin(Date.now())
                            await api('network', 'quick')
                            await refresh()
                          })
                        }
                      >
                        {tr('Випадковий HTTPS-лінк')}
                      </button>
                    )}
                    <button
                      className="ghost"
                      onClick={() =>
                        confirm(tr('Скинути мережу та налаштування гри?')) &&
                        run(async () => {
                          begin(Date.now())
                          await api('network', 'reset')
                          await refresh(true)
                        })
                      }
                    >
                      {tr('Скинути до стандартних')}
                    </button>
                  </div>
                </div>
              )}
            </details>
            <IssuesLink />
            {delayed && !h?.public && !waitingDNS && (
              <p className="alert">
                {tr(
                  'Тунель ще не готовий. Перевірте мережу, токен і маршрут або запустіть тимчасовий тунель.',
                )}{' '}
                <button className="small" onClick={() => expand(true)}>
                  {tr('Редагувати')}
                </button>{' '}
                {h.tunnel && (
                  <button
                    className="small"
                    onClick={() =>
                      run(async () => {
                        begin(Date.now())
                        await api('network', 'quick')
                        await refresh()
                      })
                    }
                  >
                    {tr('Тимчасовий тунель')}
                  </button>
                )}
              </p>
            )}
            {turn && <p>{turn}</p>}
            {h?.issues.map((x) => (
              <p key={x}>{tr(x)}</p>
            ))}
            {!!h?.saved?.length && (
              <details className="saved-games">
                <summary>
                  {tr('Збережені партії · ')}
                  {h.saved.length}
                </summary>
                {h.saved.map((game) => (
                  <button
                    key={game.id}
                    disabled={busy || !ready}
                    onClick={() => {
                      link(game)
                      go(2)
                    }}
                  >
                    {game.at
                      ? new Date(game.at).toLocaleString(locale === 'en' ? 'en-GB' : 'uk-UA')
                      : game.id}{' '}
                    · {game.count} {tr('гравців ·')}{' '}
                    {game.phase === 'LOBBY'
                      ? tr('Лобі')
                      : tr('День ') + game.day + ' · ' + tr(phases[game.phase])}{' '}
                    <ArrowRight />
                  </button>
                ))}
                <small>
                  {tr(
                    'Після перезапуску промова повернеться на паузі. Час голосування продовжує спливати. Якщо адреса змінилася, у пульті відкрийте картку відсутнього гравця й скопіюйте приватне посилання.',
                  )}
                </small>
              </details>
            )}
            {h?.recent && (
              <button
                className="resume"
                disabled={busy || !ready}
                onClick={() => {
                  link(h.recent)
                  go(2)
                }}
              >
                {tr('Повернутися до кімнати ')}
                {h.recent.id} <ArrowRight />
              </button>
            )}
          </>
        )}
        {step === 1 && (
          <section className="box pad">
            <h2>{tr('Формат гри')}</h2>
            <label className="row">
              <input type="checkbox" checked={restore} onChange={(e) => setRestore(e.target.checked)} />
              {tr('Відновити партію вручну')}
            </label>
            {restore && (
              <p>
                {tr(
                  'Запросіть людей, у пульті вкажіть номери, ролі, статуси й день. Гра почнеться лише після вашого підтвердження.',
                )}
              </p>
            )}
            <div className="choices">
              {presets.map((p, i) => (
                <button
                  key={i}
                  className={s.preset === i ? 'chosen' : ''}
                  aria-pressed={s.preset === i}
                  onClick={() => selectFormat(i)}
                >
                  <strong>{tr(p.title)}</strong>
                  <small>
                    {tr(p.description)} · {p.seats}
                    {tr(' місць')}
                  </small>
                </button>
              ))}
              <button
                className={s.preset === customFormat ? 'chosen' : ''}
                aria-pressed={s.preset === customFormat}
                onClick={() => selectFormat(customFormat)}
              >
                <strong>{tr('Кастомний')}</strong>
                <small>{tr('Власні правила й склад')}</small>
              </button>
            </div>
            <div className="fields">
              {numberInput('seats', tr('Кількість місць'), 4, 15)}
              {numberInput('speech', tr('Промова, секунд'), 10, 600)}
              {numberInput('fouls', tr('Ліміт фолів'), 1, 4)}
              {(['dayMode', 'nightMode'] as const).map((f) => (
                <div className="mode-picker" key={f}>
                  <div className="row between">
                    {f === 'dayMode' ? tr('Голосування вдень') : tr('Дії вночі')}
                    <Hint
                      text={
                        f === 'dayMode'
                          ? tr(
                              'Гравці голосують самі, підтверджують пропозицію або ведучий вносить голоси вручну. За почергового голосування ведучий теж обирає лише поточного підозрюваного.',
                            )
                          : tr(
                              'Гравці обирають самі або підтверджують пропозицію ведучого. Уночі немає таймера. Завершує хід ведучий.',
                            )
                      }
                    />
                  </div>
                  <Select
                    aria-label={f === 'dayMode' ? tr('Голосування вдень') : tr('Дії вночі')}
                    value={s[f]}
                    onChange={(e) => update({ [f]: e.target.value })}
                  >
                    {Object.entries(modes)
                      .filter(([k]) => f === 'dayMode' || k !== 'HOST_MANUAL')
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {tr(v)}
                        </option>
                      ))}
                  </Select>
                </div>
              ))}
              <label>
                {tr('Якість відео')}
                <Select
                  aria-label={tr('Якість відео')}
                  value={s.quality}
                  onChange={(e) =>
                    update({ quality: e.target.value as Settings['quality'], obsOnly1080: true })
                  }
                >
                  {Object.entries(qualities).map(([k, v]) => (
                    <option key={k} value={k}>
                      {tr(v)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            {fullHD(s.quality) && (
              <div className="quality-settings">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={s.obsOnly1080}
                    onChange={(e) => update({ obsOnly1080: e.target.checked })}
                  />
                  {tr('1080p тільки для OBS')}
                </label>
                <small>
                  {s.obsOnly1080
                    ? tr(
                        'За столом учасники отримують 480p / 720p. Шар 1080p промовця запитує тільки OBS.',
                      )
                    : tr('Для всіх гравців · 1080p для промовця за столом і в OBS.')}
                </small>
                <small className="profile-warning">
                  {tr(
                    'Передача 1080p підвищує навантаження на CPU та Upload гравців. Доступна якість залежить від вебкамери й мережі.',
                  )}
                </small>
                {s.quality === 'ultra' && !s.obsOnly1080 && (
                  <strong role="alert" className="profile-warning">
                    {tr(
                      'Лише для ПК та швидкого інтернету (~20 Мбіт/с на гравця, ~180 Мбіт/с Upload на хоста)',
                    )}
                  </strong>
                )}
              </div>
            )}
            <details open={!validRoles}>
              <summary>
                <Users />
                {tr('Склад ролей ')}
                <small>
                  {tr('Мирні · ')}
                  {civilians}
                </small>
                <ChevronDown className="end" />
              </summary>
              <div className="fields">
                {settings.map((f) => (
                  <label key={f}>
                    {tr(roles[f])}
                    <input
                      type="number"
                      min="0"
                      max={f === 'mafia' ? 6 : 1}
                      value={s.roles[f]}
                      onChange={(e) => update({ roles: { ...s.roles, [f]: +e.target.value } })}
                    />
                  </label>
                ))}
              </div>
            </details>
            {!validRoles && (
              <p className="alert">
                {tr(
                  'Зменште кількість спецролей або змініть кількість місць. Потрібна принаймні одна мафія, разом з Доном їх має бути менше половини.',
                )}
              </p>
            )}
            <details className="scene-config">
              <summary>
                <Radio />
                {tr('Тема та сцена OBS')}
                <small>{s.obsHeight}p</small>
                <ChevronDown className="end" />
              </summary>
              <SceneSettings
                settings={s}
                available={h?.themes}
                change={(key, value) => update({ [key]: value })}
              />
            </details>
            <details>
              <summary>
                <SlidersHorizontal />
                {tr('Правила, звук та оформлення')}
                {!validTime && <small className="alert">{tr('Перевірте час голосування')}</small>}
                <ChevronDown className="end" />
              </summary>
              <h3>{tr('День і голосування')}</h3>
              <div className="fields">
                <label>
                  {tr('Порядок голосування')}
                  <Select
                    aria-label={tr('Порядок голосування')}
                    value={s.sequential ? 'each' : 'all'}
                    onChange={(e) =>
                      update({
                        sequential: e.target.value === 'each',
                        voteSeconds: validTime ? s.voteSeconds : 5,
                      })
                    }
                  >
                    <option value="all">{tr('За всіх одночасно')}</option>
                    <option value="each">{tr('За кожного по черзі')}</option>
                  </Select>
                </label>
                {s.sequential ? (
                  <label>
                    {tr('Час на підозрюваного')}
                    <Select
                      aria-label={tr('Час на підозрюваного')}
                      value={s.candidateSeconds}
                      onChange={(e) => update({ candidateSeconds: +e.target.value })}
                    >
                      {[3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                          {tr(' с')}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : (
                  numberInput('voteSeconds', tr('Голосування, секунд'), 1, 120)
                )}
                <label>
                  {tr('Повторна нічия')}
                  <Select
                    aria-label={tr('Повторна нічия')}
                    value={s.tiePolicy}
                    onChange={(e) => update({ tiePolicy: e.target.value as Settings['tiePolicy'] })}
                  >
                    {Object.entries(tiePolicies).map(([k, label]) => (
                      <option key={k} value={k}>
                        {tr(label)}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <div className="fields">
                {option('mustNominate')}
                {option('reveal')}
              </div>
              {!validTime && <p className="alert">{tr('Вкажіть ціле число від 1 до 120 секунд.')}</p>}
              <p className="rule-note">
                {s.sequential
                  ? tr(
                      'У порядку висунення кожен підозрюваний отримує окремий таймер. Голос можна віддати лише раз, за підсвіченого гравця.',
                    )
                  : tr(
                      'Після самозахисту ведучий запускає спільний таймер. До закінчення часу голос можна змінити.',
                    )}{' '}
                {tr(
                  'За одного підозрюваного самозахист і голосування пропускаються. Якщо їх кілька, пропущені голоси отримає останній виставлений. За першої нічиєї — перестрілка й переголосування. Імунітет діє в обох турах.',
                )}
              </p>
              <h3>{tr('Нічні дії')}</h3>
              <div className="fields">
                {option('peaceful')}
                {option('allowPass')}
                {option('selfHeal')}
                {s.selfHeal &&
                  numberInput('selfHealLimit', tr('Самолікувань за гру · 0 без обмежень'), 0, 99)}
              </div>
              <h3>{tr('Видимість в OBS та сумісність')}</h3>
              <div className="fields">
                {option('spoilers')}
                {option('obsNight')}
                {option('compat')}
              </div>
              <h3>{tr('Звук та оформлення')}</h3>
              <div className="fields">
                {option('music')}
                {option('sfx')}
                {option('effects')}
              </div>
              <div className="fields">
                <label>
                  {tr('Колір акценту')}
                  <input
                    type="color"
                    value={s.accent}
                    onChange={(e) => update({ accent: e.target.value })}
                  />
                </label>
                <label>
                  {tr('Лого до 200 КБ')}
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      if (file.size > 204800) return error(tr('Завеликий логотип'))
                      const r = new FileReader()
                      r.onload = () => update({ logo: String(r.result) })
                      r.readAsDataURL(file)
                    }}
                  />
                </label>
                {s.logo && (
                  <button onClick={() => update({ logo: '' })}>
                    <img src={s.logo} height="36" />
                    {tr(' Прибрати')}
                  </button>
                )}
              </div>
            </details>
          </section>
        )}
        {step === 2 && links && (
          <section className="box pad">
            <h2>{tr('Запрошення до кімнати')}</h2>
            {(['play', 'host', 'broadcast'] as const).map((k, i) => {
              const Icon = [Users, Monitor, Radio][i]
              const url = k === 'broadcast' ? sceneLink(links[k]) : links[k]
              return (
                <div className="row service" key={k}>
                  <div className="symbol">
                    <Icon />
                  </div>
                  <div className="stretch">
                    <strong>{[tr('Для гостей'), tr('Пульт ведучого'), tr('Сцена OBS')][i]}</strong>
                    <small>
                      {k === 'host'
                        ? tr('Лише на цьому комп’ютері')
                        : i
                          ? tr('Приватне посилання')
                          : links[k].includes('#invite=')
                            ? tr('Захищене запрошення')
                            : links[k]}
                    </small>
                  </div>
                  <a
                    className="button"
                    target="_blank"
                    rel="noreferrer"
                    title={tr('Відкрити')}
                    href={url}
                  >
                    <ExternalLink />
                  </a>
                  <button title={tr('Показати QR-код')} onClick={() => show(url)}>
                    <QrCode />
                  </button>
                  <button
                    title={tr('Копіювати')}
                    onClick={async () => {
                      await navigator.clipboard.writeText(url)
                      copy(k)
                      setTimeout(() => copy(''), 1800)
                    }}
                  >
                    {copied === k ? <Check /> : <Copy />}
                  </button>
                </div>
              )
            })}
            <HostAccess
              key={links.id}
              id={links.id}
              onLinks={link}
              onReturn={(host) => {
                location.href = host
              }}
            />
            {links.play.startsWith('http:') && (
              <p className="alert">
                {tr(
                  'Локальне посилання працює тільки на цьому комп’ютері. Для віддалених гостей перевірте тунель.',
                )}
              </p>
            )}
            <p>
              {tr('OBS Studio → Джерела → Браузер → ')}
              {scenes[links.obsHeight ?? s.obsHeight]} × {links.obsHeight ?? s.obsHeight}
              {tr(', 60 FPS. Увімкніть керування аудіо через OBS.')}
            </p>
          </section>
        )}
        {err && <p className="alert">{tr(err)}</p>}
        <footer className="row between">
          {step ? (
            <button onClick={() => navigate(step - 1)}>
              <ArrowLeft />
              {tr('Назад')}
            </button>
          ) : (
            <div className="row hint">
              <Info />
              {tr('Якщо Windows запитає про доступ до мережі, натисніть «Дозволити».')}
            </div>
          )}
          <button
            className="primary"
            disabled={busy || !h || (step === 0 && !ready) || (step === 1 && !valid)}
            onClick={next}
          >
            {[tr('Далі'), tr('Створити кімнату'), tr('Перейти в пульт ведучого')][step]}
            <ArrowRight />
          </button>
        </footer>
      </main>
      {dialog && (
        <Modal
          title={
            dialog === 'stop'
              ? tr('Зупинити сервер?')
              : dialog === 'help'
                ? tr('Допомога')
                : tr('QR-код')
          }
          close={() => show('')}
        >
          {dialog === 'stop' ? (
            <>
              <p>{tr('З’єднання всіх учасників буде завершено. Гра збережеться на диску.')}</p>
              <button
                className="primary"
                onClick={() =>
                  run(async () => {
                    await api('stop', {})
                    show('stopped')
                  })
                }
              >
                {tr('Зупинити сервер')}
              </button>
            </>
          ) : dialog === 'help' ? (
            <Help
              port={h?.port}
              height={step >= 2 ? (links?.obsHeight ?? s.obsHeight) : s.obsHeight}
              media={h?.mediaPorts}
            />
          ) : (
            <div className="room-qr">
              <QRCodeSVG
                value={dialog}
                marginSize={4}
                size={448}
                level="M"
                title={tr('QR-код кімнати')}
              />
              <strong>
                {dialog === links?.play
                  ? tr('Для гостей')
                  : dialog === links?.host
                    ? tr('Приватний пульт ведучого')
                    : tr('Приватна сцена OBS')}
              </strong>
              {dialog !== links?.play && <small>{tr('Не показуйте цей код гравцям і в ефірі.')}</small>}
              {dialog.startsWith('http://127.0.0.1') && (
                <small className="warn">
                  {tr('Це локальна адреса. Для входу з телефона потрібне публічне посилання.')}
                </small>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
