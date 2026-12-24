export type Frame = { left: number; top: number; width: number; height: number }
import type { Settings } from '../../shared/model'
export function cardAspect(layout: Settings['cardLayout']) {
  return layout === 'standard' ? 4 / 3 : 16 / 9
}
const down = (n: number) => Math.floor(n * 64) / 64
const available = (length: number, cells: number, gap: number) => (length + gap) / cells - gap

// Try each row count before distributing the spare seats. Laying out a flex
// row greedily can leave one camera by itself, even when 4+4+3 would fit.
function rowsFor(n: number, width: number, height: number, gap: number, fixed: boolean, aspect: number) {
  let best = -Infinity,
    choice = 1
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows)
    const w = available(width, cols, gap),
      h = available(height, rows, gap)
    if (w <= 0 || h <= 0) continue
    const score = fixed
      ? Math.min(w, h * aspect)
      : -Math.abs(Math.log(available(width, n / rows, gap) / h / 1.5)) -
        0.65 * Math.log(cols / Math.floor(n / rows))
    if (score > best) {
      best = score
      choice = rows
    }
  }
  return choice
}
export function fitCards(n: number, width: number, height: number, gap: number, aspect = 4 / 3) {
  const rows = rowsFor(n, width, height, gap, true, aspect)
  const w = Math.max(
    1,
    down(Math.min(available(width, Math.ceil(n / rows), gap), available(height, rows, gap) * aspect)),
  )
  return { width: w, height: down(w / aspect) }
}

function balanced(
  n: number,
  width: number,
  height: number,
  gap: number,
  fixed: boolean,
  aspect: number,
) {
  const rows = rowsFor(n, width, height, gap, fixed, aspect)
  const size = fitCards(n, width, height, gap, aspect)
  const h = fixed ? size.height : available(height, rows, gap)
  const top = (height + gap - rows * (h + gap)) / 2
  const boxes: Frame[] = []
  for (let row = 0; row < rows; row++) {
    const count = Math.floor(n / rows) + (row < n % rows ? 1 : 0)
    const w = fixed ? size.width : available(width, count, gap)
    const x = (width + gap - count * (w + gap)) / 2
    for (let j = 0; j < count; j++)
      boxes.push({ left: x + j * (w + gap), top: top + row * (h + gap), width: w, height: h })
  }
  return boxes
}

// One matrix for every phase. A focused player occupies at most 2×2 ordinary
// cards. A smaller side / top pane can preserve more camera area on short
// tables and phones. Compare useful video area, not the surrounding gutters.
export function arrange(
  n: number,
  width: number,
  height: number,
  gap: number,
  fixed: boolean,
  focus: boolean,
  aspect = 4 / 3,
): Frame[] {
  if (!n) return []
  gap = Math.min(gap, Math.min(width, height) / (2 * n))
  if (!focus || n < 3) return balanced(n, width, height, gap, fixed, aspect)
  let best: Frame[] = [],
    score = 0
  function consider(boxes: Frame[]) {
    const area = ({ width: w, height: h }: Frame) =>
      fixed ? w * h : Math.min(w, h * aspect) ** 2 / aspect
    const total = boxes.reduce((sum, b) => sum + area(b), 0)
    if (total > score) {
      score = total
      best = boxes
    }
  }
  for (let rows = 2; rows <= n; rows++) {
    const cols = Math.max(2, Math.ceil((n + 3) / rows))
    const mw = available(width, cols, gap),
      mh = available(height, rows, gap)
    const w = fixed ? Math.min(mw, mh * aspect) : mw,
      h = fixed ? w / aspect : mh
    if (w <= 0 || h <= 0) continue
    const x = (width + gap - cols * (w + gap)) / 2,
      y = (height + gap - rows * (h + gap)) / 2
    const frames = [{ left: x + gap / 2, top: y + gap / 2, width: 2 * w, height: 2 * h }]
    // Fill the two short rows beside the speaker, then balance the rows below.
    for (let i = 0; i < rows && frames.length < n; i++) {
      const start = i < 2 ? 2 : 0
      const remaining = n - frames.length
      const count = Math.min(cols - start, Math.ceil(remaining / (i < 2 ? 2 - i : rows - i)))
      if (!count) continue
      const cell = fixed ? w : available((cols - start) * (w + gap) - gap, count, gap)
      const left = x + start * (w + gap) + (fixed ? ((cols - start - count) * (w + gap)) / 2 : 0)
      for (let j = 0; j < count; j++)
        frames.push({ left: left + j * (cell + gap), top: y + i * (h + gap), width: cell, height: h })
    }
    if (frames.length === n) consider(frames)
  }
  if (fixed) {
    for (const beside of [true, false]) {
      for (let rows = 1; rows < n; rows++) {
        const cols = Math.ceil((n - 1) / rows)
        for (const factor of [2, 1.75, 1.5, 1.35]) {
          const cw = cols + (beside ? factor : 0),
            ch = rows + (beside ? 0 : factor)
          const w = Math.min(
            (width - gap * (cols - (beside ? 0 : 1))) / cw,
            ((height - gap * (rows - (beside ? 1 : 0))) * aspect) / ch,
            width / factor,
            (height * aspect) / factor,
          )
          if (w <= 0) continue
          const h = w / aspect,
            heroW = w * factor,
            heroH = h * factor
          const peers = balanced(
            n - 1,
            width - (beside ? heroW + gap : 0),
            height - (beside ? 0 : heroH + gap),
            gap,
            true,
            aspect,
          )
          if (peers[0].width * 2 + 0.03 < heroW || peers[0].width * 1.28 > heroW) continue
          const inset = Math.min(...peers.map((p) => (beside ? p.left : p.top)))
          consider([
            {
              left: beside ? inset : (width - heroW) / 2,
              top: beside ? (height - heroH) / 2 : inset,
              width: heroW,
              height: heroH,
            },
            ...peers.map((p) => ({
              ...p,
              left: p.left + (beside ? heroW + gap : 0),
              top: p.top + (beside ? 0 : heroH + gap),
            })),
          ])
        }
      }
    }
  }
  return best
}
