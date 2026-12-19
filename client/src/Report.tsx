import { useRef, useState } from 'react'
import { Bug, Check, ExternalLink, ImagePlus, Send, X } from 'lucide-react'
import { Modal } from './main'
import {
  formatLog,
  issueText,
  maxEncoded,
  maxPhotos,
  privateText,
  type ReportTarget,
  type ReportResult,
  type Diagnostics,
} from '../../shared/reports'
import { snapshot } from './diagnostics'

// Re-encode selected pictures into a bounded browser-generated JPEG without
// carrying EXIF, filenames or any external resources into a report.
async function prepare(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw Error('Виберіть PNG, JPEG або WebP до 8 МБ.')
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    for (const limit of [1920, 1536, 1200, 960, 720]) {
      const scale = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight))
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const result = canvas.toDataURL('image/jpeg', 0.84)
      if (result.length <= maxEncoded) return result
    }
    throw Error()
  } catch {
    throw Error('Не вдалося підготувати картинку. Спробуйте інший файл або зменште розмір.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function ReportDialog({
  target,
  role,
  access,
  close,
}: {
  target: ReportTarget
  role: 'host' | 'play'
  access: string
  close: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, describe] = useState('')
  const [images, attach] = useState<string[]>([])
  const [diagnostics, include] = useState<Diagnostics>()
  const [pending, busy] = useState(false)
  const [error, warn] = useState('')
  const [result, done] = useState<ReportResult>()
  const [manual, draft] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [initial] = useState(target)
  const changed = initial.repo !== target.repo || initial.enabled !== target.enabled
  const auto = initial.enabled && !manual
  const report = { title, description, diagnostics, images }
  const unsafe = privateText(title + '\n' + description)
  const valid =
    !pending && !unsafe && !changed && title.trim().length >= 3 && description.trim().length >= 5
  const body = issueText(report, role, false)
  const newIssue =
    'https://github.com/' + initial.repo + '/issues/new?title=' + encodeURIComponent(body.title)
  const url = newIssue + '&body=' + encodeURIComponent(body.body)
  const long = url.length > 7300
  async function add(files: File[]) {
    if (pending || !files.length) return
    if (files.length + images.length > maxPhotos) {
      warn('Можна додати до трьох картинок.')
      return
    }
    busy(true)
    warn('')
    try {
      const converted = []
      for (const file of files) converted.push(await prepare(file))
      attach([...images, ...converted])
    } catch (e) {
      warn((e as Error).message)
    } finally {
      busy(false)
    }
  }
  async function send() {
    if (!valid || !auto || !access) return
    busy(true)
    warn('')
    try {
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-mafia-report': access },
        body: JSON.stringify({ ...report, repo: initial.repo }),
        signal: AbortSignal.timeout(70000),
      })
      const value = await res.json()
      if (!res.ok) warn(value.error || 'Не вдалося створити Issue.')
      else done(value)
    } catch {
      warn('Зв’язок перервано. Перевірте список Issues перед повторним надсиланням.')
    } finally {
      busy(false)
    }
  }
  function download(i: number) {
    return (
      <a key={i} href={images[i - 1]} download={'mafiahost-' + i + '.jpg'}>
        Зберегти знімок {i}
      </a>
    )
  }
  return (
    <Modal
      title={result ? 'Репорт надіслано' : 'Повідомити про проблему'}
      close={() => {
        if (!pending) close()
      }}
    >
      {result ? (
        <div className="editor" role="status">
          <a href={result.url} target="_blank" rel="noreferrer" className="row">
            <Check />
            Відкрити Issue №{result.number}
            <ExternalLink />
          </a>
          {!!result.missing.length && (
            <div className="input-failure">
              GitHub створив Issue, але не прийняв частину зображень. Додайте їх у коментар до цієї ж
              Issue.
              {result.missing.map(download)}
            </div>
          )}
          <button onClick={close}>Готово</button>
        </div>
      ) : (
        <form
          className="report-form"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault()
              void add(Array.from(e.clipboardData.files))
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void add(Array.from(e.dataTransfer.files))
          }}
        >
          <small>
            Репорт побачать усі, хто має доступ до{' '}
            <a href={'https://github.com/' + initial.repo + '/issues'} target="_blank" rel="noreferrer">
              {initial.repo}
            </a>
            . У відкритому репозиторії він буде публічним. Приховайте обличчя, ролі й приватні дані на
            знімках.
          </small>
          <label>
            Заголовок
            <input
              required
              autoFocus
              minLength={3}
              maxLength={120}
              value={title}
              disabled={pending}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Що не працює?"
            />
          </label>
          <label>
            Опис
            <textarea
              required
              minLength={5}
              maxLength={4000}
              rows={4}
              disabled={pending}
              value={description}
              onChange={(e) => describe(e.target.value)}
              placeholder="Що ви зробили, чого очікували та що сталося?"
            />
          </label>
          <input
            ref={input}
            aria-label="Вибрати зображення"
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            multiple
            onChange={(e) => {
              void add(Array.from(e.target.files || []))
              e.target.value = ''
            }}
          />
          <button
            type="button"
            disabled={pending || images.length >= maxPhotos}
            onClick={() => input.current?.click()}
          >
            <ImagePlus />
            Додати зображення · {images.length}/{maxPhotos}
          </button>
          <small>PNG, JPG або WebP до 8 МБ. Можна перетягнути файл або вставити його з буфера.</small>
          {images.length > 0 && (
            <div className="report-images">
              {images.map((src, i) => (
                <div key={i}>
                  <img src={src} alt={'Знімок ' + (i + 1)} />
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={'Прибрати знімок ' + (i + 1)}
                    onClick={() => attach(images.filter((_, n) => n !== i))}
                  >
                    <X />
                  </button>
                </div>
              ))}
            </div>
          )}
          <label className="row">
            <input
              type="checkbox"
              disabled={pending}
              checked={!!diagnostics}
              onChange={(e) => include(e.target.checked ? snapshot() : undefined)}
            />
            Додати логи сесії
          </label>
          {diagnostics && (
            <details>
              <summary>Переглянути логи перед надсиланням</summary>
              <pre>{formatLog(diagnostics)}</pre>
            </details>
          )}
          {unsafe && (
            <small className="alert">
              Приберіть із тексту посилання на гру, ключі та довгі ідентифікатори.
            </small>
          )}
          {changed && (
            <small className="alert">Налаштування GitHub змінилися. Відкрийте форму знову.</small>
          )}
          {error && (
            <div className="input-failure" role="alert">
              {error}
              {auto && (
                <button
                  type="button"
                  onClick={() => {
                    draft(true)
                    warn('')
                  }}
                >
                  Відкрити чернетку натомість
                </button>
              )}
            </div>
          )}
          {auto ? (
            <button className="primary" disabled={!valid || !access}>
              <Send />
              {pending ? 'Обробляємо…' : 'Створити Issue на GitHub'}
            </button>
          ) : (
            <>
              <small>
                {initial.enabled ? 'Ручне надсилання.' : 'Ведучий не налаштував ключ GitHub.'} Чернетка
                відкриється у вашому акаунті. Підтвердьте публікацію на GitHub.
              </small>
              {!!images.length && (
                <div className="input-failure">
                  У режимі чернетки збережіть і прикріпіть зображення на GitHub вручну.
                  {images.map((_, i) => download(i + 1))}
                </div>
              )}
              {long && (
                <label>
                  Скопіюйте довгий опис у форму GitHub
                  <textarea value={body.body} readOnly onFocus={(e) => e.target.select()} />
                </label>
              )}
              {valid ? (
                <a className="button" href={long ? newIssue : url} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  Відкрити чернетку на GitHub
                </a>
              ) : (
                <button type="button" disabled>
                  <Bug />
                  Заповніть заголовок і опис
                </button>
              )}
            </>
          )}
        </form>
      )}
    </Modal>
  )
}
