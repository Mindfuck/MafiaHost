import { rules } from './rules'
import { Select } from './Select'
import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Bug,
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
import { Brand, Modal } from './main'
import {
  modes,
  scenes,
  tiePolicies,
  phases,
  presets,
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
async function api(path: string, body?: unknown) {
  const res = await fetch('/api/' + path, {
    headers: { 'x-mafia': 'setup', 'content-type': 'application/json' },
    method: body === undefined ? 'GET' : 'POST',
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error)
  return data
}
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
            'Оновити «Мафію» до ' +
              next.tag +
              '?\nАктивних підключень — ' +
              next.connected +
              '. Перезапуск від’єднає всіх учасників. Незбережені зміни в майстрі буде втрачено. Адреса тунелю може змінитися.',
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
        setError('Залишилася попередня версія. Перевірте журнал запуску.')
      setInfo(next)
      lock(next.status !== 'idle')
      setRetry(0)
    } catch (e) {
      setRetry((value) => value + 1)
      if (!active) setError(install ? (e as Error).message : 'Не вдалося зв’язатися з сервером.')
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
    checking: 'Перевіряємо реліз…',
    downloading: 'Завантаження · ' + (info?.progress || 0) + '%',
    preparing: 'Перевіряємо й розпаковуємо архів…',
    restarting: 'Перезапускаємо сервер…',
    idle: '',
  }
  const note = error || info?.message
  return (
    <section className="box updates" aria-label="Оновлення гри">
      <div className="row between wrapline">
        <div aria-live="polite">
          <strong>Мафія {info && 'v' + info.current}</strong>
          {active ? (
            <small>{labels[info.status]}</small>
          ) : info?.available ? (
            <small className="good">Доступна версія {info.tag}</small>
          ) : (
            !note && <small>{busy ? 'Перевіряємо GitHub…' : 'Установлено актуальну версію'}</small>
          )}
        </div>
        {!active && (
          <div className="row wrapline">
            <button className="small" disabled={busy} onClick={() => void refresh(true)}>
              <RefreshCw className={busy ? 'spin' : ''} />
              Перевірити оновлення
            </button>
            {info?.available && info.portable && info.verified && (
              <button
                className="small primary"
                disabled={busy}
                onClick={() => void refresh(false, true)}
              >
                <Download />
                Завантажити й оновити
              </button>
            )}
          </div>
        )}
      </div>
      {active && info.status === 'downloading' && (
        <progress aria-label="Завантаження" max={100} value={info.progress} />
      )}
      {active && retry > 35 && (
        <p className="warn">
          Немає зв’язку. Відкрийте майстер із меню «Мафія» або запустіть програму повторно.
        </p>
      )}
      {note && (
        <p className="warn" role="status">
          {note}
        </p>
      )}
      {!active && info?.available && (
        <>
          {(!info.portable || !info.verified) && (
            <p>
              Для цієї інсталяції доступне ручне оновлення.{' '}
              <a
                href={'https://github.com/Mindfuck/MafiaHost/releases/tag/' + info.tag}
                target="_blank"
                rel="noreferrer"
              >
                Відкрити реліз на GitHub
              </a>
            </p>
          )}
          {info.notes && (
            <details>
              <summary>
                Що нового у {info.tag}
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

function ReportSettings({
  config,
  refresh,
}: {
  config: Health['reports']
  refresh: () => Promise<void>
}) {
  const [repo, setRepo] = useState(config.repo)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [saved, setSaved] = useState('')
  async function update(disable = false) {
    setBusy(true)
    warn('')
    setSaved('')
    try {
      const result = await api(
        'reports/config',
        disable ? 'disable' : { repo: repo.trim(), token: token.trim() },
      )
      setToken('')
      setRepo(result.repo)
      await refresh()
      setSaved(
        disable
          ? 'Ключ видалено. Доступні чернетки GitHub.'
          : 'Репозиторій доступний. Ключ збережено на сервері.',
      )
    } catch (e) {
      warn((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const tokenUrl =
    'https://github.com/settings/personal-access-tokens/new?name=MafiaHost+Reports&issues=write&expires_in=30&target_name=' +
    encodeURIComponent(repo.split('/')[0])
  return (
    <details
      className="box net"
      onToggle={(e) => {
        if (!e.currentTarget.open) setToken('')
      }}
    >
      <summary>
        <Bug />
        Репорти у GitHub
        <span className={config.enabled ? 'optional good' : 'optional'}>
          {config.enabled ? 'Увімкнено' : 'Чернетки'}
        </span>
        <ChevronDown className="end" />
      </summary>
      <div className="pad">
        <p>
          Ведучий і гравці можуть повідомляти про проблеми зі столу. Без ключа GitHub відкриється
          чернетка. З ключем кожен учасник зможе створювати Issues від імені власника ключа.
        </p>
        {config.managed ? (
          <strong>Ключ задано в середовищі сервера · {config.repo}</strong>
        ) : (
          <>
            <div className="report-form">
              <label>
                Власник/репозиторій
                <input
                  autoComplete="off"
                  disabled={busy}
                  maxLength={140}
                  value={repo}
                  onChange={(e) => {
                    setRepo(e.target.value)
                    setToken('')
                    setSaved('')
                  }}
                />
              </label>
              <small>
                <a href={tokenUrl} target="_blank" rel="noreferrer">
                  Створити окремий ключ GitHub
                </a>
                . Виберіть один репозиторій і дозвіл Issues → Read and write. Не давайте доступу до коду.
                Для приватних звітів виберіть приватний репозиторій.
              </small>
              <label>
                Ключ GitHub
                <input
                  type="password"
                  disabled={busy}
                  autoComplete="new-password"
                  value={token}
                  placeholder={config.enabled ? 'Збережено · введіть новий для заміни' : 'github_pat_…'}
                  maxLength={512}
                  onChange={(e) => {
                    setToken(e.target.value.trim())
                    setSaved('')
                  }}
                />
              </label>
              <small>
                Ключ зберігається у файлі data/reports.json на комп’ютері ведучого. Не пересилайте цей
                файл.
              </small>
              <div className="row wrapline">
                <button disabled={busy || !token || !repo} onClick={() => void update()}>
                  {busy ? 'Зачекайте…' : 'Зберегти ключ'}
                </button>
                {config.enabled && (
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          'Видалити локальний ключ GitHub і вимкнути автоматичне створення Issues?',
                        )
                      )
                        void update(true)
                    }}
                  >
                    Видалити ключ
                  </button>
                )}
              </div>
              {error && (
                <small className="alert" role="alert">
                  {error}
                </small>
              )}
              {saved && (
                <small className="good" role="status">
                  {saved}
                </small>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  )
}
const steps = ['Система', 'Налаштування гри', 'Посилання', 'Перед ефіром']
const checklist = [
  'Гості бачать і чують ведучого',
  'Камери й мікрофони перевірено',
  'OBS показує сцену без пульта',
  'Музика тихіша за голоси',
]
function TunnelGuide({ port = 3000 }: { port?: number }) {
  return (
    <div className="tunnel-guide">
      <ol>
        <li>Додайте власний домен у Cloudflare й дочекайтеся активації DNS.</li>
        <li>
          У{' '}
          <a href="https://dash.cloudflare.com/" target="_blank" rel="noreferrer">
            панелі Cloudflare
          </a>{' '}
          перейдіть у Networking → Tunnels. Натисніть Create a tunnel, дайте тунелю назву й виберіть
          систему.
        </li>
        <li>
          Із команди встановлення скопіюйте лише токен після <code>--token</code> або{' '}
          <code>service install</code>. Програма вже містить cloudflared. Збережіть токен у таємниці.
        </li>
        <li>
          У майстрі вкажіть майбутнє ім’я сайту, наприклад <code>game.example.org</code>, і токен.
          Натисніть «Зберегти та перевірити». Зачекайте підключення у Cloudflare.
        </li>
        <li>
          Виберіть тунель, далі Routes → Add route → Published application. Укажіть піддомен{' '}
          <code>game</code>, свій домен і сервіс HTTP з адресою <code>127.0.0.1:{port}</code>. Збережіть
          маршрут.
        </li>
        <li>
          Дочекайтеся зеленого статусу HTTPS. Якщо порт майстра змінився, виправте його в маршруті. Для
          медіа окремо потрібен доступ до LiveKit або TURN.
        </li>
      </ol>
      <a
        href="https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/"
        target="_blank"
        rel="noreferrer"
      >
        Інструкція Cloudflare
      </a>
    </div>
  )
}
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
      <h3>1. Запуск</h3>
      <p>
        Відкрийте MafiaHost.app на Mac, MafiaHost.exe на Windows або MafiaHost на Linux. Дозвольте
        LiveKit доступ у брандмауері. Дочекайтеся зелених індикаторів і перевірте камеру з іншої мережі.
        Для прямого зв’язку потрібен доступ до UDP {media?.udp ?? 7882} або TCP {media?.tcp ?? 7881}.
        HTTPS-тунель передає сайт і сигналізацію. На Mac перевірте дозвіл на локальну мережу для
        застосунку й браузера та вхідні з’єднання LiveKit. Якщо лобі відкрилось, а медіа немає, натисніть
        «Перевірити з’єднання» у верхній панелі.
      </p>
      <h3>2. Постійна адреса гри</h3>
      <TunnelGuide port={port} />
      <h3>3. TURN</h3>
      <p>
        Якщо гостям заважає NAT, додайте URL, логін і пароль від coturn або провайдера. Використовуйте
        тимчасові облікові дані, доступні учасникам. За закритого входу до самого LiveKit розмістіть його
        на доступному VPS.
      </p>
      <h3>4. OBS Studio</h3>
      <p>
        Додайте джерело «Браузер», вставте приватне посилання сцени, задайте {scenes[height]} × {height}{' '}
        і 60 FPS. Увімкніть «Керувати аудіо через OBS». Надсилайте гостям лише перше посилання.
      </p>
      <h3>5. Власне оформлення</h3>
      <p>
        Додайте тему з атласом roles.png у client/dist/assets/themes. У грі є денний та нічний джаз Джона
        Бартманна (CC0). Для власного супроводу розмістіть файли в assets/music та assets/sfx. Докладні
        назви файлів зазначені в README.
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
    [done, mark] = useState<number[]>([]),
    [turn, test] = useState(''),
    [turnOK, setTurnOK] = useState(false),
    [started, begin] = useState(Date.now()),
    [now, tick] = useState(Date.now()),
    [expanded, expand] = useState(false)
  const [restore, setRestore] = useState(false)
  const busy = running || installing
  const update = (v: Partial<Settings>) => set({ ...s, ...v })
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
      test('Перевіряємо підключення до TURN…')
      const ok = await probeTurn(value.network).catch(() => false)
      setTurnOK(ok)
      test(
        ok
          ? 'TURN готовий до ретрансляції'
          : 'TURN недоступний. Перевірте адресу й пароль або приберіть необов’язкові параметри TURN.',
      )
    } else {
      test('')
      setTurnOK(true)
    }
  }
  const local = h?.tunnelState === 'local'
  const ready = !!h?.live && (local || h.public) && turnOK && !err
  const elapsed = Math.max(0, Math.floor((now - started) / 1000))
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
    else if (step === 3 && links) location.href = links.host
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
        {rules[k][0]}
      </label>
      <Hint text={rules[k][1]} />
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
      title: 'Ігровий сервер',
      sub: h ? 'Локальний порт ' + h.port : 'Локальне підключення',
      ok: !!h,
      status: 'Працює',
      bad: err ? 'Недоступний' : 'Підключаємося…',
    },
    {
      icon: Video,
      title: 'Медіасервер LiveKit',
      sub: h?.mediaPorts
        ? 'Медіасервер · UDP ' + h.mediaPorts.udp + ' · TCP ' + h.mediaPorts.tcp
        : 'Відео та звук у реальному часі',
      ok: h?.live,
      status: 'Підключено',
      bad: elapsed < 90 ? 'Запускається…' : 'Перевірте LiveKit',
    },
    {
      icon: Globe,
      title: 'Публічний HTTPS-тунель',
      sub: local ? 'Публічне посилання не потрібне' : h?.url || 'Cloudflare Tunnel',
      ok: local || h?.public,
      status: local ? 'Локальна гра' : 'Активний',
      bad:
        h?.tunnelState === 'stopped'
          ? 'Зупинено'
          : delayed
            ? 'Триває довше'
            : h?.url
              ? 'Перевіряємо HTTPS…'
              : 'Створюємо тунель…',
    },
  ]
  if (dialog === 'stopped')
    return (
      <div className="center">
        <Brand />
        <h2>Сервер зупинено</h2>
        <p>Можете закрити вкладку.</p>
      </div>
    )
  return (
    <div className="setup">
      <header>
        <div className="wrap row between">
          <Brand />
          <div className="row">
            <button className="ghost" onClick={() => show('help')}>
              <CircleHelp />
              Допомога
            </button>
            <button
              className="stop"
              disabled={installing}
              title="Зупинити сервер"
              onClick={() => show('stop')}
            >
              <Power />
              <span>Зупинити сервер</span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <section className="hero">
          <div className="eyebrow">
            <span /> СТУДІЯ ВЕДУЧОГО
          </div>
          <h1>Майстер запуску</h1>
          <p>Підготуйте кімнату для гри в Мафію наживо</p>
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
              <span>{x}</span>
            </button>
          ))}
        </nav>
        {step === 0 && (
          <>
            {h && <Updates lock={lock} />}
            <section className="box diagnostic">
              <div className="row between title">
                <h2>Стан системи</h2>
                <button className="small" disabled={busy} onClick={() => run(() => refresh())}>
                  <RefreshCw className={busy ? 'spin' : ''} />
                  Перевірити ще раз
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
                    {!ok && !delayed && !err ? <RefreshCw className="spin" /> : <i />}
                    {ok ? status : bad}
                  </span>
                </div>
              ))}
              {!ready && (
                <p className="check-wait" role="status">
                  {elapsed} с ·{' '}
                  {h && !local && !h.public
                    ? 'Створення тунелю та перевірка HTTPS можуть зайняти кілька хвилин. Зачекайте, перевірка повторюється автоматично.'
                    : 'Перевіряємо служби. Перехід відкриється, коли вони будуть готові.'}
                </p>
              )}
            </section>
            <details open={expanded} onToggle={(e) => expand(e.currentTarget.open)} className="box net">
              <summary>
                <SlidersHorizontal />
                Власний домен і TURN<span className="optional">Опційно</span>
                <ChevronDown className="end" />
              </summary>
              {h?.tunnel && (
                <details className="pad">
                  <summary>Як створити постійний тунель і підключити домен</summary>
                  <TunnelGuide port={h.port} />
                </details>
              )}
              {n && (
                <div className="pad">
                  <p>
                    {h?.localOnly
                      ? 'У локальному режимі тунель вимкнено. Для публічної гри перезапустіть без LOCAL_ONLY=1.'
                      : h?.tunnel
                        ? 'Налаштуйте тунель на http://127.0.0.1:' + h.port
                        : 'Для керування тунелем додайте cloudflared у bin/ і перезапустіть сервер.'}
                  </p>
                  <div className="fields">
                    {(['domain', 'token', 'turn', 'username', 'password'] as const).map((f, i) => (
                      <label key={f}>
                        {
                          ['Домен Cloudflare', 'Токен тунелю', 'TURN URL', 'Логін TURN', 'Пароль TURN'][
                            i
                          ]
                        }
                        <input
                          disabled={i < 2 && !h?.tunnel}
                          placeholder={
                            ['mafia.example.com', '••••••••', 'turn:relay.example.com:3478'][i]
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
                      Зберегти та перевірити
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
                        Випадковий HTTPS-лінк
                      </button>
                    )}
                    <button
                      className="ghost"
                      onClick={() =>
                        confirm('Скинути мережу та налаштування гри?') &&
                        run(async () => {
                          begin(Date.now())
                          await api('network', 'reset')
                          await refresh(true)
                        })
                      }
                    >
                      Скинути до стандартних
                    </button>
                  </div>
                </div>
              )}
            </details>
            {h?.reports && <ReportSettings config={h.reports} refresh={() => refresh()} />}
            {delayed && !h?.public && (
              <p className="alert">
                Тунель ще не готовий. Перевірте мережу, токен і маршрут або запустіть тимчасовий тунель.{' '}
                <button className="small" onClick={() => expand(true)}>
                  Редагувати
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
                    Тимчасовий тунель
                  </button>
                )}
              </p>
            )}
            {turn && <p>{turn}</p>}
            {h?.issues.map((x) => (
              <p key={x}>{x}</p>
            ))}
            {!!h?.saved?.length && (
              <details className="saved-games">
                <summary>Збережені партії · {h.saved.length}</summary>
                {h.saved.map((game) => (
                  <button
                    key={game.id}
                    disabled={busy || !ready}
                    onClick={() => {
                      link(game)
                      go(2)
                    }}
                  >
                    {game.at ? new Date(game.at).toLocaleString('uk-UA') : game.id} · {game.count}{' '}
                    гравців ·{' '}
                    {game.phase === 'LOBBY' ? 'Лобі' : 'День ' + game.day + ' · ' + phases[game.phase]}{' '}
                    <ArrowRight />
                  </button>
                ))}
                <small>
                  Після перезапуску промова повернеться на паузі. Час голосування продовжує спливати.
                  Якщо адреса змінилася, у пульті відкрийте картку відсутнього гравця й скопіюйте
                  приватне посилання.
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
                Повернутися до кімнати {h.recent.id} <ArrowRight />
              </button>
            )}
          </>
        )}
        {step === 1 && (
          <section className="box pad">
            <h2>Формат гри</h2>
            <label className="row">
              <input type="checkbox" checked={restore} onChange={(e) => setRestore(e.target.checked)} />
              Відновити партію вручну
            </label>
            {restore && (
              <p>
                Запросіть людей, у пульті вкажіть номери, ролі, статуси й день. Гра почнеться лише після
                вашого підтвердження.
              </p>
            )}
            <div className="choices">
              {presets.map((p, i) => (
                <button
                  key={i}
                  className={s.preset === i ? 'chosen' : ''}
                  onClick={() => update({ ...p, preset: i })}
                >
                  <strong>{p.title}</strong>
                  <small>
                    {p.description} · {p.seats} місць
                  </small>
                </button>
              ))}
            </div>
            <div className="fields">
              {numberInput('seats', 'Кількість місць', 4, 15)}
              {numberInput('speech', 'Промова, секунд', 10, 600)}
              {numberInput('fouls', 'Ліміт фолів', 1, 4)}
              {(['dayMode', 'nightMode'] as const).map((f) => (
                <div className="mode-picker" key={f}>
                  <div className="row between">
                    {f === 'dayMode' ? 'Голосування вдень' : 'Дії вночі'}
                    <Hint
                      text={
                        f === 'dayMode'
                          ? 'Гравці голосують самі, підтверджують пропозицію або ведучий вносить голоси вручну. За почергового голосування ведучий теж обирає лише поточного підозрюваного.'
                          : 'Гравці обирають самі або підтверджують пропозицію ведучого. Уночі немає таймера. Завершує хід ведучий.'
                      }
                    />
                  </div>
                  <Select
                    aria-label={f === 'dayMode' ? 'Голосування вдень' : 'Дії вночі'}
                    value={s[f]}
                    onChange={(e) => update({ [f]: e.target.value })}
                  >
                    {Object.entries(modes)
                      .filter(([k]) => f === 'dayMode' || k !== 'HOST_MANUAL')
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </Select>
                </div>
              ))}
              <label>
                Якість відео
                <Select
                  aria-label="Якість відео"
                  value={s.quality}
                  onChange={(e) =>
                    update({ quality: e.target.value as Settings['quality'], obsOnly1080: true })
                  }
                >
                  {Object.entries(qualities).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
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
                  1080p тільки для OBS
                </label>
                <small>
                  {s.obsOnly1080
                    ? 'За столом учасники отримують 480p / 720p. Шар 1080p промовця запитує тільки OBS.'
                    : 'Для всіх гравців · 1080p для промовця за столом і в OBS.'}
                </small>
                <small className="profile-warning">
                  Передача 1080p підвищує навантаження на CPU та Upload гравців. Доступна якість залежить
                  від вебкамери й мережі.
                </small>
                {s.quality === 'ultra' && !s.obsOnly1080 && (
                  <strong role="alert" className="profile-warning">
                    Лише для ПК та швидкого інтернету (~20 Мбіт/с на гравця, ~180 Мбіт/с Upload на хоста)
                  </strong>
                )}
              </div>
            )}
            <details open={!validRoles}>
              <summary>
                <Users />
                Склад ролей <small>Мирні · {civilians}</small>
                <ChevronDown className="end" />
              </summary>
              <div className="fields">
                {settings.map((f) => (
                  <label key={f}>
                    {roles[f]}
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
                Зменште кількість спецролей або змініть кількість місць. Потрібна принаймні одна мафія,
                разом з Доном їх має бути менше половини.
              </p>
            )}
            <details className="scene-config">
              <summary>
                <Radio />
                Тема та сцена OBS<small>{s.obsHeight}p</small>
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
                Правила, звук та оформлення
                {!validTime && <small className="alert">Перевірте час голосування</small>}
                <ChevronDown className="end" />
              </summary>
              <h3>День і голосування</h3>
              <div className="fields">
                <label>
                  Порядок голосування
                  <Select
                    aria-label="Порядок голосування"
                    value={s.sequential ? 'each' : 'all'}
                    onChange={(e) =>
                      update({
                        sequential: e.target.value === 'each',
                        voteSeconds: validTime ? s.voteSeconds : 5,
                      })
                    }
                  >
                    <option value="all">За всіх одночасно</option>
                    <option value="each">За кожного по черзі</option>
                  </Select>
                </label>
                {s.sequential ? (
                  <label>
                    Час на підозрюваного
                    <Select
                      aria-label="Час на підозрюваного"
                      value={s.candidateSeconds}
                      onChange={(e) => update({ candidateSeconds: +e.target.value })}
                    >
                      {[3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n} с
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : (
                  numberInput('voteSeconds', 'Голосування, секунд', 1, 120)
                )}
                <label>
                  Повторна нічия
                  <Select
                    aria-label="Повторна нічия"
                    value={s.tiePolicy}
                    onChange={(e) => update({ tiePolicy: e.target.value as Settings['tiePolicy'] })}
                  >
                    {Object.entries(tiePolicies).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <div className="fields">
                {option('mustNominate')}
                {option('reveal')}
              </div>
              {!validTime && <p className="alert">Вкажіть ціле число від 1 до 120 секунд.</p>}
              <p className="rule-note">
                {s.sequential
                  ? 'У порядку висунення кожен підозрюваний отримує окремий таймер. Голос можна віддати лише раз, за підсвіченого гравця.'
                  : 'Після самозахисту ведучий запускає спільний таймер. До закінчення часу голос можна змінити.'}{' '}
                За одного підозрюваного самозахист і голосування пропускаються. Якщо їх кілька, пропущені
                голоси отримає останній виставлений. За першої нічиєї — перестрілка й переголосування.
                Імунітет діє в обох турах.
              </p>
              <h3>Нічні дії</h3>
              <div className="fields">
                {option('peaceful')}
                {option('allowPass')}
                {option('selfHeal')}
                {s.selfHeal &&
                  numberInput('selfHealLimit', 'Самолікувань за гру · 0 без обмежень', 0, 99)}
              </div>
              <h3>Видимість в OBS та сумісність</h3>
              <div className="fields">
                {option('spoilers')}
                {option('obsNight')}
                {option('compat')}
              </div>
              <h3>Звук та оформлення</h3>
              <div className="fields">
                {option('music')}
                {option('sfx')}
                {option('effects')}
              </div>
              <div className="fields">
                <label>
                  Колір акценту
                  <input
                    type="color"
                    value={s.accent}
                    onChange={(e) => update({ accent: e.target.value })}
                  />
                </label>
                <label>
                  Лого до 200 КБ
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      if (file.size > 204800) return error('Завеликий логотип')
                      const r = new FileReader()
                      r.onload = () => update({ logo: String(r.result) })
                      r.readAsDataURL(file)
                    }}
                  />
                </label>
                {s.logo && (
                  <button onClick={() => update({ logo: '' })}>
                    <img src={s.logo} height="36" /> Прибрати
                  </button>
                )}
              </div>
            </details>
          </section>
        )}
        {step === 2 && links && (
          <section className="box pad">
            <h2>Запрошення до кімнати</h2>
            {(['play', 'host', 'broadcast'] as const).map((k, i) => {
              const Icon = [Users, Monitor, Radio][i]
              return (
                <div className="row service" key={k}>
                  <div className="symbol">
                    <Icon />
                  </div>
                  <div className="stretch">
                    <strong>{['Для гостей', 'Пульт ведучого', 'Сцена OBS'][i]}</strong>
                    <small>{i ? 'Приватне посилання' : links[k]}</small>
                  </div>
                  <a
                    className="button"
                    target="_blank"
                    rel="noreferrer"
                    title="Відкрити"
                    href={links[k]}
                  >
                    <ExternalLink />
                  </a>
                  <button title="Показати QR-код" onClick={() => show(links[k])}>
                    <QrCode />
                  </button>
                  <button
                    title="Копіювати"
                    onClick={async () => {
                      await navigator.clipboard.writeText(links[k])
                      copy(k)
                      setTimeout(() => copy(''), 1800)
                    }}
                  >
                    {copied === k ? <Check /> : <Copy />}
                  </button>
                </div>
              )
            })}
            {links.play.startsWith('http:') && (
              <p className="alert">
                Локальне посилання працює тільки на цьому комп’ютері. Для віддалених гостей перевірте
                тунель.
              </p>
            )}
            <p>
              OBS Studio → Джерела → Браузер → {scenes[links.obsHeight ?? s.obsHeight]} ×{' '}
              {links.obsHeight ?? s.obsHeight}, 60 FPS. Увімкніть керування аудіо через OBS.
            </p>
          </section>
        )}
        {step === 3 && (
          <section className="box pad">
            <h2>Чекліст перед ефіром</h2>
            {checklist.map((q, i) => (
              <label key={q} className="row service">
                <input
                  type="checkbox"
                  checked={done.includes(i)}
                  onChange={() => mark(done.includes(i) ? done.filter((n) => n !== i) : [...done, i])}
                />
                {q}
              </label>
            ))}
          </section>
        )}
        {err && <p className="alert">{err}</p>}
        <footer className="row between">
          {step ? (
            <button onClick={() => navigate(step - 1)}>
              <ArrowLeft />
              Назад
            </button>
          ) : (
            <div className="row hint">
              <Info />
              Якщо Windows запитає про доступ до мережі, натисніть «Дозволити».
            </div>
          )}
          <button
            className="primary"
            disabled={busy || !h || (step === 0 && !ready) || (step === 1 && !valid)}
            onClick={next}
          >
            {['Далі', 'Створити кімнату', 'Далі', 'Перейти в пульт ведучого'][step]}
            <ArrowRight />
          </button>
        </footer>
      </main>
      {dialog && (
        <Modal
          title={dialog === 'stop' ? 'Зупинити сервер?' : dialog === 'help' ? 'Допомога' : 'QR-код'}
          close={() => show('')}
        >
          {dialog === 'stop' ? (
            <>
              <p>З’єднання всіх учасників буде завершено. Гра збережеться на диску.</p>
              <button
                className="primary"
                onClick={() =>
                  run(async () => {
                    await api('stop', {})
                    show('stopped')
                  })
                }
              >
                Зупинити сервер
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
              <QRCodeSVG value={dialog} marginSize={4} size={448} level="M" title="QR-код кімнати" />
              <strong>
                {dialog === links?.play
                  ? 'Для гостей'
                  : dialog === links?.host
                    ? 'Приватний пульт ведучого'
                    : 'Приватна сцена OBS'}
              </strong>
              {dialog !== links?.play && <small>Не показуйте цей код гравцям і в ефірі.</small>}
              {dialog.startsWith('http://127.0.0.1') && (
                <small className="warn">
                  Це локальна адреса. Для входу з телефона потрібне публічне посилання.
                </small>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
