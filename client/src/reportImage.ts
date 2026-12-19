import { jpegPrefix, maxEncoded } from '../../shared/reports'

// The screenshot, file picker and annotation export all share the server's
// image budget. Export pixels only, never EXIF, the editor history or layers.
export function encodeImage(source: HTMLImageElement | HTMLCanvasElement) {
  const width = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const height = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx || !width || !height) throw Error('Зображення недоступне.')
  for (const limit of [1920, 1536, 1200, 960, 720]) {
    const scale = Math.min(1, limit / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const result = canvas.toDataURL('image/jpeg', 0.84)
    if (result.startsWith(jpegPrefix) && result.length <= maxEncoded) return result
  }
  throw Error('Зображення завелике. Зменште його та спробуйте знову.')
}

export async function prepare(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw Error('Виберіть PNG, JPEG або WebP до 8 МБ.')
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return encodeImage(img)
  } catch {
    throw Error('Не вдалося підготувати картинку. Спробуйте інший файл або зменште розмір.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Freeze the state synchronously in the click handler, before React opens
// the dialog and before the lazy renderer loads. Never draw live media.
export function copyTable(table: HTMLElement) {
  const copy = table.cloneNode(true) as HTMLElement
  copy
    .querySelectorAll(
      'video,audio,canvas,iframe,.cover,.deal,.art,.vector,.visits,.role-scene,.my-role,.role-badge,.my-mark,.private-note,.turn-tag,.inspection,.announcement,.claims,.caption em[data-role],input,textarea',
    )
    .forEach((el) => el.remove())
  copy.querySelectorAll('[data-role]').forEach((el) => el.removeAttribute('data-role'))
  copy.querySelectorAll('[data-private]').forEach((el) => {
    el.removeAttribute('title')
    el.textContent = '••••'
  })
  copy
    .querySelectorAll('.tile')
    .forEach((tile) =>
      tile.classList.remove(
        'mob',
        'clear',
        'visited',
        'active-turn',
        'targeted',
        'proposed',
        'can-pick',
      ),
    )
  const selects = table.querySelectorAll('select')
  copy.querySelectorAll('select').forEach((el, i) => {
    el.selectedIndex = selects[i].selectedIndex
  })
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  Object.assign(copy.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    zIndex: '-1000',
    pointerEvents: 'none',
    width: table.clientWidth + 'px',
    height: table.clientHeight + 'px',
  })
  return copy
}

export async function captureTable(table: HTMLElement): Promise<string | null> {
  let copy: HTMLElement | undefined
  try {
    copy = copyTable(table)
    const width = table.clientWidth,
      height = table.clientHeight
    const { default: render } = await import('html2canvas-pro')
    document.body.append(copy)
    const canvas = await render(copy, {
      logging: false,
      backgroundColor: '#101013',
      imageTimeout: 3500,
      windowWidth: width,
      windowHeight: height,
      scale: Math.min(2, 1920 / Math.max(width, height)),
      ignoreElements: (el) => el.id === 'root' || el.tagName === 'IFRAME',
      signal: AbortSignal.timeout(12000),
    })
    return encodeImage(canvas)
  } catch {
    return null
  } finally {
    copy?.remove()
  }
}
