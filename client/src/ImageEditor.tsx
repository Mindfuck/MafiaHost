import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { Check, PenLine, Redo2, Square, Type, Undo2 } from 'lucide-react'
import { Modal } from './main'
import { encodeImage } from './reportImage'

type Point = { x: number; y: number }
type Mark =
  | { tool: 'pen'; color: string; width: number; points: Point[] }
  | { tool: 'mask'; start: Point; end: Point }
  | { tool: 'text'; color: string; size: number; at: Point; text: string }
const colors = [
  ['#ff404e', 'Червоний'],
  ['#ffdb3a', 'Жовтий'],
  ['#42f3b5', 'Зелений'],
  ['#51baff', 'Блакитний'],
  ['#ffffff', 'Білий'],
  ['#101013', 'Чорний'],
]
function renderMark(ctx: CanvasRenderingContext2D, m: Mark) {
  ctx.save()
  if (m.tool === 'mask') {
    ctx.fillStyle = '#101013'
    ctx.fillRect(
      Math.min(m.start.x, m.end.x),
      Math.min(m.start.y, m.end.y),
      Math.abs(m.end.x - m.start.x),
      Math.abs(m.end.y - m.start.y),
    )
  } else if (m.tool === 'pen') {
    const [p] = m.points
    ctx.strokeStyle = m.color
    ctx.lineWidth = m.width
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    if (m.points.length === 1) ctx.lineTo(p.x + 0.1, p.y)
    for (const point of m.points) ctx.lineTo(point.x, point.y)
    ctx.stroke()
  } else {
    const { width, height } = ctx.canvas
    const size = Math.min(m.size, height * 0.65)
    ctx.font = 'bold ' + size + 'px "Manrope Variable", sans-serif'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(2, size * 0.11)
    const limit = width * 0.96
    const x = Math.max(
      width * 0.02,
      Math.min(m.at.x, width * 0.98 - Math.min(limit, ctx.measureText(m.text).width)),
    )
    const y = Math.max(size * 0.68, Math.min(m.at.y, height - size * 0.68))
    ctx.strokeStyle = m.color === '#101013' ? '#ffffff' : '#101013'
    ctx.strokeText(m.text, x, y, limit)
    ctx.fillStyle = m.color
    ctx.fillText(m.text, x, y, limit)
  }
  ctx.restore()
}

export function ImageEditor({
  src,
  close,
  save,
  attach,
}: {
  src: string
  close: () => void
  save: (value: string) => void
  attach: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [base, load] = useState<HTMLImageElement>()
  const [tool, select] = useState<Mark['tool']>('pen')
  const [color, ink] = useState(colors[0][0])
  const [weight, setWeight] = useState(5)
  const [label, type] = useState('')
  const [at, place] = useState<Point>()
  const [error, warn] = useState('')
  const [history, change] = useState<{ marks: Mark[]; cursor: number }>({ marks: [], cursor: 0 })
  const drag = useRef<{ id: number; mark: Exclude<Mark, { tool: 'text' }> | null } | null>(null)
  useEffect(() => {
    let active = true
    const img = new Image()
    img.src = src
    img
      .decode()
      .then(() => {
        if (active) load(img)
      })
      .catch(() => {
        if (active) warn('Не вдалося відкрити зображення.')
      })
    return () => {
      active = false
    }
  }, [src])
  const scale = base ? Math.max(0.7, Math.max(base.naturalWidth, base.naturalHeight) / 1200) : 1
  const textMark = useMemo<Mark | undefined>(
    () =>
      base && tool === 'text' && label.trim()
        ? {
            tool: 'text',
            text: label.trim(),
            color,
            size: (16 + weight * 3) * scale,
            at: at ?? { x: base.naturalWidth * 0.12, y: base.naturalHeight * 0.5 },
          }
        : undefined,
    [base, tool, label, color, weight, at, scale],
  )
  const paint = useCallback(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !base) return
    ctx.drawImage(base, 0, 0)
    for (let i = 0; i < history.cursor; i++) renderMark(ctx, history.marks[i])
    if (textMark) renderMark(ctx, textMark)
    if (drag.current?.mark) renderMark(ctx, drag.current.mark)
  }, [base, history, textMark])
  useLayoutEffect(paint, [paint])
  function commit(mark: Mark) {
    change((old) => {
      const marks = [...old.marks.slice(0, old.cursor), mark]
      return { marks, cursor: marks.length }
    })
  }
  function addText() {
    if (textMark) commit(textMark)
    type('')
    place(undefined)
  }
  function undo() {
    if (textMark) {
      type('')
      return
    }
    change((old) => ({ ...old, cursor: Math.max(0, old.cursor - 1) }))
  }
  function redo() {
    change((old) => ({ ...old, cursor: Math.min(old.marks.length, old.cursor + 1) }))
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const el = e.currentTarget,
      box = el.getBoundingClientRect()
    return {
      x: ((e.clientX - box.left) * el.width) / box.width,
      y: ((e.clientY - box.top) * el.height) / box.height,
    }
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (!base || e.button !== 0 || drag.current) return
    const p = point(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tool === 'text') place(p)
    drag.current = {
      id: e.pointerId,
      mark:
        tool === 'mask'
          ? { tool, start: p, end: p }
          : tool === 'pen'
            ? { tool, color, width: weight * scale, points: [p] }
            : null,
    }
    paint()
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (drag.current?.id !== e.pointerId) return
    const p = point(e)
    const m = drag.current.mark
    if (!m) {
      place(p)
      return
    }
    if (m.tool === 'pen') m.points.push(p)
    else m.end = p
    paint()
  }
  function up(e: PointerEvent<HTMLCanvasElement>) {
    if (drag.current?.id !== e.pointerId) return
    move(e)
    const mark = drag.current.mark
    drag.current = null
    if (mark) commit(mark)
  }
  function finish() {
    if (!canvas.current || !base || drag.current) return
    try {
      // Save only the composited pixels, including any pending label.
      paint()
      save(history.cursor || textMark ? encodeImage(canvas.current) : src)
    } catch {
      warn('Не вдалося зберегти зміни. Спробуйте ще раз.')
    }
  }
  return (
    <Modal title="Редагувати знімок" close={close}>
      <div
        className="annotation"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !(e.target instanceof HTMLInputElement)) {
            e.preventDefault()
            if (e.shiftKey) redo()
            else undo()
          }
        }}
      >
        <div className="row tools" role="group" aria-label="Інструменти">
          {(
            [
              ['pen', PenLine, 'Ручка'],
              ['text', Type, 'Текст'],
              ['mask', Square, 'Затулити'],
            ] as const
          ).map(([key, Icon, title]) => (
            <button
              key={key}
              aria-pressed={tool === key}
              className={tool === key ? 'chosen' : ''}
              onClick={() => {
                if (key !== tool) {
                  addText()
                  select(key)
                }
              }}
            >
              <Icon />
              <span>{title}</span>
            </button>
          ))}
          <div className="row history">
            <button title="Скасувати зміну" disabled={!history.cursor && !textMark} onClick={undo}>
              <Undo2 />
            </button>
            <button
              title="Повернути зміну"
              disabled={!!textMark || history.cursor === history.marks.length}
              onClick={redo}
            >
              <Redo2 />
            </button>
          </div>
        </div>
        {tool !== 'mask' && (
          <div className="row wrapline brush">
            <div className="row palette">
              {colors.map(([value, name]) => (
                <button
                  title={name}
                  key={value}
                  style={{ background: value }}
                  aria-pressed={value === color}
                  onClick={() => ink(value)}
                >
                  {color === value && <Check />}
                </button>
              ))}
            </div>
            <label className="row">
              Розмір
              <input
                type="range"
                min="2"
                max="14"
                value={weight}
                onChange={(e) => setWeight(+e.target.value)}
              />
            </label>
          </div>
        )}
        {tool === 'text' && (
          <div className="row add-text">
            <input
              autoFocus
              placeholder="Введіть підпис"
              maxLength={90}
              value={label}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) addText()
              }}
            />
            <button disabled={!textMark} onClick={addText}>
              Додати
            </button>
          </div>
        )}
        <small>
          {tool === 'pen'
            ? 'Малюйте мишею або пальцем на зображенні.'
            : tool === 'text'
              ? 'Торкніться знімка в місці підпису або перетягніть його. Натисніть «Додати» для наступного підпису.'
              : 'Проведіть по діагоналі, щоб закрити приватні дані непрозорим прямокутником.'}
        </small>
        <div className="canvas-frame">
          <canvas
            aria-label="Полотно редактора"
            ref={canvas}
            width={base?.naturalWidth || 1}
            height={base?.naturalHeight || 1}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onLostPointerCapture={(e) => {
              if (drag.current?.id === e.pointerId) {
                drag.current = null
                paint()
              }
            }}
          />
        </div>
        {error && (
          <small role="alert" className="alert">
            {error}
          </small>
        )}
        <div className="row edit-actions">
          <button onClick={close}>Назад</button>
          <button className="primary" disabled={!base} onClick={finish}>
            {attach ? 'Зберегти й прикріпити' : 'Зберегти зміни'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
