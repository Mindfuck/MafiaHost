import { tr } from './i18n'
import { Select } from './Select'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  Check,
  Mic,
  MicOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react'
import { cardAspect } from './fitCards'
import type { CameraStyle, Settings } from '../../shared/model'
import { useDeepVoice } from './voice'
import { Brand, Language } from './main'
import { testSpeakers } from './sound'
import { percentTrack } from './percentTrack'
import { canSelectOutput, outputPicker, useSink } from './output'

export const baseFrame: CameraStyle = { mirror: false, fill: false, zoom: 100, x: 50, y: 50 }
export function frameStyle(f = baseFrame) {
  return {
    objectFit: f.fill ? ('cover' as const) : ('contain' as const),
    objectPosition: f.x + '% ' + f.y + '%',
    transformOrigin: f.x + '% ' + f.y + '%',
    transform: 'scaleX(' + (f.mirror ? -1 : 1) + ') scale(' + f.zoom / 100 + ')',
    translate: f.mirror ? 100 - 2 * f.x + '% 0' : undefined,
  }
}
export type Devices = {
  output?: string
  frame?: CameraStyle
  deep?: boolean
  clean?: boolean
  cam: boolean
  mic: boolean
  audio: string
  video: string
}
type Kind = 'audio' | 'video'
const labels = { audio: 'Мікрофон', video: 'Камера' }
const defaults = {
  audio: { noiseSuppression: true, autoGainControl: true, echoCancellation: true },
  video: { width: 1280, height: 720, frameRate: 30 },
}

function describe(error: unknown) {
  if (!window.isSecureContext) return 'Відкрийте гру через HTTPS або localhost'
  if (!navigator.mediaDevices?.getUserMedia) return 'Браузер не підтримує захоплення медіа'
  switch ((error as DOMException)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Немає дозволу'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Пристрій не знайдено. Виберіть інший'
    case 'NotReadableError':
    case 'AbortError':
      return 'Пристрій зайнятий або вимкнений у системі'
    default:
      return 'Не вдалося увімкнути пристрій'
  }
}

// Each request owns one input. Never restart the working input to retry the other one.
function useInput(kind: Kind, enabled: boolean, id: string, clean = true) {
  const [attempt, setAttempt] = useState(0)
  const [result, set] = useState<{ id?: string; track?: MediaStreamTrack; error?: string }>({})
  useEffect(() => {
    set({})
    if (!enabled) return
    let closed = false
    let stream: MediaStream | undefined
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          [kind]: {
            ...defaults[kind],
            ...(kind === 'audio' ? { noiseSuppression: clean, autoGainControl: clean } : {}),
            deviceId: id ? { exact: id } : undefined,
          },
        })
        if (closed) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const [track] = stream.getTracks()
        track.onended = () => {
          if (!closed) {
            set({ error: 'Пристрій відключено або доступ відкликано' })
          }
        }
        set({ track, id })
      } catch (error) {
        if (!closed) {
          set({ error: describe(error) })
        }
      }
    }
    // Mobile browsers may end or permanently mute the capture while suspended.
    let timer = 0
    function recover() {
      clearTimeout(timer)
      if (document.hidden) return
      timer = window.setTimeout(() => {
        const track = stream?.getTracks()[0]
        if (!closed && !document.hidden && track && (track.readyState === 'ended' || track.muted))
          setAttempt((n) => n + 1)
      }, 1600)
    }
    document.addEventListener('visibilitychange', recover)
    window.addEventListener('pageshow', recover)
    void open()
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', recover)
      window.removeEventListener('pageshow', recover)
      closed = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [kind, enabled, id, attempt, clean])
  const track =
    enabled && result.id === id && result.track?.readyState === 'live' ? result.track : undefined
  return {
    enabled,
    track,
    error: enabled && result.error ? tr(result.error) : undefined,
    waiting: enabled && !result.error && !track,
    retry: () => setAttempt((n) => n + 1),
  }
}

export function useInputs(d: Devices, active: boolean, allowMic: boolean, allowCamera = true) {
  const video = useInput('video', active && allowCamera && d.cam, d.video)
  const [failed, fallback] = useState(false)
  useEffect(() => {
    if (!d.deep) fallback(false)
  }, [d.deep])
  const deep = !!d.deep && !failed
  const audio = useInput(
    'audio',
    active && allowMic && d.mic,
    d.audio,
    deep ? false : failed || d.clean !== false,
  )
  const processed = useDeepVoice(audio.track, deep, () => fallback(true))
  return { video, audio: { ...audio, track: processed || audio.track }, enhanced: !!processed, failed }
}
type Inputs = ReturnType<typeof useInputs>

function MicTest({ track, output }: { track: MediaStreamTrack; output?: string }) {
  const meter = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState(tr('Скажіть щось…'))
  const [context, setContext] = useState<AudioContext>()
  const [recording, record] = useState(false)
  const [clip, setClip] = useState('')
  const preview = useRef<HTMLAudioElement>(null)
  useSink(preview, output, clip)
  const [error, warn] = useState('')
  const stop = useRef<() => void>(undefined)
  useEffect(() => {
    const ctx = new AudioContext()
    setContext(ctx)
    const source = ctx.createMediaStreamSource(new MediaStream([track]))
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    source.connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    let peak = 0,
      lastSound = 0
    const resume = () => {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    }
    window.addEventListener('pointerdown', resume)
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(data)
      const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
      peak = Math.max(peak * 0.84, Math.min(1, Math.sqrt(rms * 3)))
      if (meter.current) meter.current.style.transform = 'scaleX(' + peak + ')'
      if (rms > 0.008) lastSound = Date.now()
      setStatus(
        ctx.state !== 'running'
          ? tr('Увімкнути індикатор')
          : Date.now() - lastSound < 1600
            ? tr('Чути звук')
            : tr('Скажіть щось…'),
      )
    }, 60)
    return () => {
      stop.current?.()
      clearInterval(timer)
      window.removeEventListener('pointerdown', resume)
      source.disconnect()
      void ctx.close()
    }
  }, [track])
  useEffect(() => {
    if (clip) return () => URL.revokeObjectURL(clip)
  }, [clip])
  function sample() {
    warn('')
    setClip('')
    try {
      const recorder = new MediaRecorder(new MediaStream([track]))
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      recorder.onstop = () => {
        if (chunks.length) setClip(URL.createObjectURL(new Blob(chunks, { type: chunks[0].type })))
        else warn(tr('Запис недоступний. Перевірте індикатор звуку.'))
        record(false)
      }
      recorder.start()
      record(true)
      const timer = setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop()
      }, 3000)
      stop.current = () => {
        clearTimeout(timer)
        recorder.onstop = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
    } catch {
      warn(tr('Браузер не підтримує запис. Перевірте індикатор звуку.'))
    }
  }
  return (
    <>
      <div className="row between mic-level">
        <div className="level" aria-label={tr('Рівень мікрофона')}>
          <div ref={meter} />
        </div>
        {status === tr('Увімкнути індикатор') ? (
          <button type="button" className="small" onClick={() => void context?.resume()}>
            {status}
          </button>
        ) : (
          <small>{status}</small>
        )}
      </div>
      <div className="row test-buttons">
        {typeof MediaRecorder !== 'undefined' && (
          <button className="small" type="button" disabled={recording} onClick={sample}>
            <AudioLines />
            {recording ? tr('Говоріть…') : clip ? tr('Ще раз') : tr('Записати 3 с')}
          </button>
        )}
        <button className="small" type="button" disabled={recording} onClick={testSpeakers}>
          <Volume2 />
          {tr('Тест динаміків')}
        </button>
      </div>
      {clip && <audio ref={preview} controls src={clip} aria-label={tr('Прослухати запис')} />}
      {error && <small>{error}</small>}
    </>
  )
}

export function DeviceCheck({
  inputs,
  devices,
  edit,
  confirm,
  error,
  guest,
  layout,
  seat,
}: {
  layout: Settings['cardLayout']
  seat?: number
  inputs: Inputs
  devices: Devices
  edit: (d: Devices) => void
  confirm: (name: string) => void
  error?: string
  guest?: boolean
}) {
  const [name, set] = useState(localStorage.mafiaName || '')
  const [pickerError, outputError] = useState('')
  const [devicesList, list] = useState<MediaDeviceInfo[]>([])
  const video = useRef<HTMLVideoElement>(null)
  const { video: camera, audio: mic } = inputs
  useEffect(() => {
    const el = video.current!
    el.srcObject = camera.track ? new MediaStream([camera.track]) : null
    return () => {
      el.srcObject = null
    }
  }, [camera.track])
  useEffect(() => {
    let cancelled = false
    const refresh = () =>
      navigator.mediaDevices
        ?.enumerateDevices?.()
        .then((items) => {
          if (!cancelled) list(items.filter((d) => d.deviceId))
        })
        .catch(() => {})
    void refresh()
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh)
    return () => {
      cancelled = true
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh)
    }
  }, [camera.track, mic.track, devices.output])
  const [measured, measure] = useState<number>()
  useEffect(() => {
    const card = document.querySelector<HTMLElement>('.table .tile[data-seat="' + seat + '"]')
    if (!card) return
    const observer = new ResizeObserver(
      ([
        {
          contentRect: { width, height },
        },
      ]) => {
        if (width && height) measure(width / height)
      },
    )
    observer.observe(card)
    return () => observer.disconnect()
  }, [layout, seat])
  const ratio = measured || cardAspect(layout)
  const frame = devices.frame ?? baseFrame
  const frameEdit = (change: Partial<CameraStyle>) =>
    edit({ ...devices, frame: { ...frame, ...change } })
  // Both object-position and the zoom origin use frame percentages. The
  // remaining space can be negative (a crop) or positive (letterboxing).
  const pan = useRef<{
    id: number
    startX: number
    startY: number
    dx: number
    dy: number
    frame: CameraStyle
  } | null>(null)
  const draggable = !!camera.track && (frame.fill || frame.zoom > 100)
  const failed = camera.error || mic.error
  const waiting = camera.waiting || mic.waiting
  const content = (
    <form
      className="device-check"
      onSubmit={(e) => {
        e.preventDefault()
        if (waiting || (guest && !name.trim())) return
        if (guest) localStorage.mafiaName = name.trim()
        confirm(name.trim())
      }}
    >
      <div className="row between">
        {guest && <Brand />}
        <Language />
      </div>
      {guest && <h2>{tr('Приєднатися до гри')}</h2>}
      <div
        className="mirror"
        data-pan={draggable || undefined}
        onPointerDown={(e) => {
          const v = video.current
          if (!draggable || !v?.videoWidth || !e.isPrimary || e.button !== 0) return
          const { width, height } = v.getBoundingClientRect()
          const fit = frame.fill ? Math.max : Math.min
          const scale = fit(width / v.videoWidth, height / v.videoHeight)
          const zoom = frame.zoom / 100
          pan.current = {
            id: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            dx: (width / zoom - scale * v.videoWidth) * (frame.mirror ? -1 : 1),
            dy: height / zoom - scale * v.videoHeight,
            frame,
          }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const p = pan.current
          if (!p || p.id !== e.pointerId) return
          const shift = (value: number, delta: number, space: number) =>
            Math.abs(space) < 1
              ? value
              : Math.max(0, Math.min(100, Math.round(value + (100 * delta) / space)))
          frameEdit({
            x: shift(p.frame.x, e.clientX - p.startX, p.dx),
            y: shift(p.frame.y, e.clientY - p.startY, p.dy),
          })
        }}
        onLostPointerCapture={() => {
          pan.current = null
        }}
        style={{ aspectRatio: String(ratio), maxWidth: 42 * ratio + 'dvh' }}
        aria-label={tr('Попередній перегляд картки')}
      >
        <video style={frameStyle(frame)} muted autoPlay playsInline ref={video} hidden={!camera.track} />
        {!camera.track && (
          <div className="mirror-status">
            <VideoOff />
            {camera.waiting ? tr('Дозвольте доступ до камери') : camera.error || tr('Камеру вимкнено')}
          </div>
        )}
      </div>
      <div className="row preview-controls">
        <small>
          {layout === 'auto'
            ? measured
              ? tr('Поточна картка')
              : tr('Адаптивний кадр за столом')
            : layout === 'standard'
              ? '4:3'
              : '16:9'}
        </small>
        <button
          type="button"
          aria-label={tr('Мікрофон')}
          aria-pressed={devices.mic}
          onClick={() => edit({ ...devices, mic: !devices.mic })}
        >
          {mic.enabled && !mic.error ? <Mic /> : <MicOff />}
        </button>
        <button
          type="button"
          aria-label={tr('Камера')}
          aria-pressed={devices.cam}
          onClick={() => edit({ ...devices, cam: !devices.cam })}
        >
          {camera.enabled && !camera.error ? <Video /> : <VideoOff />}
        </button>
      </div>
      <div className="row">
        {(['video', 'audio'] as const).map((kind) => (
          <Select
            key={kind}
            aria-label={tr(labels[kind])}
            value={devices[kind]}
            onChange={(e) =>
              edit({ ...devices, [kind]: e.target.value, [kind === 'audio' ? 'mic' : 'cam']: true })
            }
          >
            <option value="">
              {tr(labels[kind])}
              {tr(' · типово')}
            </option>
            {devicesList
              .filter((x) => x.kind === kind + 'input')
              .map((x, i) => (
                <option key={x.deviceId} value={x.deviceId}>
                  {x.label || tr(labels[kind]) + ' ' + (i + 1)}
                </option>
              ))}
          </Select>
        ))}
      </div>
      <details className="frame-settings">
        <summary>{tr('Кадрування й віддзеркалення')}</summary>
        <small>
          {tr(
            'Збільште масштаб і перетягніть зображення або скористайтеся повзунками. Ваше кадрування побачать за столом і в OBS. ',
          )}
          {layout === 'auto' && tr('Пропорції залежать від екрана й кількості гравців.')}
        </small>
        <label className="row">
          <input
            type="checkbox"
            checked={frame.mirror}
            onChange={(e) => frameEdit({ mirror: e.target.checked })}
          />
          {tr('Віддзеркалити відео')}
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={!frame.fill}
            onChange={(e) =>
              frameEdit({ fill: !e.target.checked, ...(e.target.checked ? { zoom: 100 } : {}) })
            }
          />
          {tr('Адаптувати зображення під розмір картки')}
        </label>
        {(['zoom', 'x', 'y'] as const).map((k, i) => (
          <label key={k} className="row">
            {[tr('Масштаб'), tr('По горизонталі'), tr('По вертикалі')][i]}
            <input
              type="range"
              {...(k === 'zoom' ? percentTrack(frame.zoom, 100, 200) : percentTrack(frame[k]))}
              onChange={(e) => frameEdit({ [k]: +e.target.value })}
            />
            {frame[k]}%
          </label>
        ))}
        <button type="button" className="small" onClick={() => frameEdit(baseFrame)}>
          {tr('Скинути кадр')}
        </button>
      </details>
      {canSelectOutput ? (
        <label>
          {tr('Динаміки')}
          <Select
            aria-label={tr('Динаміки')}
            value={devices.output || ''}
            onChange={async (e) => {
              const output = e.target.value
              outputError('')
              if (output === '@choose' && outputPicker) {
                try {
                  const sink = await outputPicker()
                  list((old) => [...old.filter((x) => x.deviceId !== sink.deviceId), sink])
                  edit({ ...devices, output: sink.deviceId })
                } catch {
                  outputError(tr('Пристрій не вибрано. Перевірте дозвіл на вибір динаміків.'))
                }
              } else edit({ ...devices, output })
            }}
          >
            <option value="">{tr('Системний вихід')}</option>
            {devicesList
              .filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default')
              .map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || tr('Динаміки ') + (i + 1)}
                </option>
              ))}
            {outputPicker && <option value="@choose">{tr('Вибрати інший вихід…')}</option>}
          </Select>
          {pickerError && <small>{pickerError}</small>}
        </label>
      ) : (
        <small>{tr('Динаміки можна вибрати в налаштуваннях системи.')}</small>
      )}
      <label>
        {tr('Обробка голосу')}
        <Select
          value={devices.deep ? 'deep' : devices.clean === false ? 'off' : 'browser'}
          onChange={(e) =>
            edit({ ...devices, clean: e.target.value === 'browser', deep: e.target.value === 'deep' })
          }
        >
          <option value="browser">{tr('Браузер · шумозаглушення й автогучність')}</option>
          <option value="deep">{tr('DeepFilterNet3 · локальне очищення голосу')}</option>
          <option value="off">{tr('Без шумозаглушення')}</option>
        </Select>
      </label>
      {devices.deep && (
        <small role="status">
          {inputs.failed
            ? tr('DeepFilterNet3 недоступний або перевантажений. Працює обробка браузера.')
            : inputs.enhanced
              ? tr('DeepFilterNet3 активний · 48 кГц')
              : mic.track
                ? tr('Завантажуємо фільтр (~22 МБ). Тимчасово чути оригінал.')
                : tr('Фільтр запуститься з мікрофоном.')}
        </small>
      )}
      {mic.track ? (
        <MicTest key={mic.track.id} track={mic.track} output={devices.output} />
      ) : (
        <div className="row between">
          <small>
            {mic.waiting
              ? tr('Дозвольте доступ до мікрофона')
              : mic.error
                ? tr('Мікрофон недоступний')
                : tr('Мікрофон вимкнено')}
          </small>
          <button className="small" type="button" onClick={testSpeakers}>
            <Volume2 />
            {tr('Тест динаміків')}
          </button>
        </div>
      )}
      {failed && (
        <div className="input-failure" role="alert">
          {(['video', 'audio'] as const).map(
            (kind) =>
              inputs[kind].error && (
                <strong key={kind}>
                  {tr(labels[kind])} · {inputs[kind].error}
                </strong>
              ),
          )}
          {[mic.error, camera.error].includes(tr('Немає дозволу')) && (
            <small>
              {tr(
                'Якщо запит не з’являється, відкрийте дозволи сайту біля адреси, дозвольте потрібний пристрій і повторіть. Перевірте також доступ браузера в налаштуваннях системи.',
              )}
            </small>
          )}
          <button
            type="button"
            className="small"
            onClick={() => {
              if (mic.error) mic.retry()
              if (camera.error) camera.retry()
            }}
          >
            <RefreshCw />
            {tr('Повторити запит')}
          </button>
        </div>
      )}
      <small>
        {waiting
          ? tr('Дайте дозвіл у браузері або вимкніть непотрібний пристрій під відео.')
          : tr(
              'Під час перевірки вас ніхто не бачить і не чує. Тестовий запис лишається на цьому пристрої.',
            )}
      </small>
      {guest && (
        <label>
          {tr('Ваш нікнейм')}
          <input
            autoFocus
            required
            maxLength={24}
            value={name}
            onChange={(e) => set(e.target.value)}
            placeholder={tr('Введіть ім’я')}
          />
        </label>
      )}
      {error && <p className="alert">{tr(error)}</p>}
      <button className="primary" disabled={waiting || (guest && !name.trim())}>
        {guest ? (
          <>
            {tr('Сісти за стіл')}
            <ArrowRight />
          </>
        ) : (
          <>
            <Check />
            {tr('Застосувати')}
          </>
        )}
      </button>
    </form>
  )
  return guest ? (
    <div className="center prejoin">
      <div className="box pad">{content}</div>
    </div>
  ) : (
    content
  )
}
