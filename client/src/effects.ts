import { nights, type View } from '../../shared/model'

// Only use the decision the server disclosed to this viewer. Never reconstruct
// the cause of a public elimination from player roles or from private guesses.
export type Effect =
  'shot' | 'blade' | 'heal' | 'shield' | 'charm' | 'sheriff' | 'don' | 'search' | 'seal' | 'loss'
export function decisionEffect(v: View): Effect | undefined {
  const c = v.confirmed
  if (
    !c?.target ||
    !nights.includes(v.phase) ||
    v.meeting ||
    (v.user === 'broadcast' && !v.settings.obsNight) ||
    (v.user === 'play' && !c.actors.includes(v.me))
  )
    return
  const seen = (...phases: string[]) =>
    v.nightMarks.some(
      (m) =>
        m.target === c.target &&
        m.state === 'confirmed' &&
        m.night === (v.nightNumber || v.day) &&
        phases.includes(m.phase),
    )
  switch (c.phase) {
    case 'ESCORT':
      return 'charm'
    case 'DOCTOR':
      return seen('MAFIA', 'MANIAC') ? 'shield' : 'heal'
    case 'MAFIA':
      return seen('DOCTOR') ? 'shield' : 'shot'
    case 'MANIAC':
      return seen('DOCTOR') ? 'shield' : 'blade'
    case 'DOCTOR_CHECK':
      return 'search'
    case 'SHERIFF':
      return 'sheriff'
    case 'DON':
      return 'don'
  }
}

const tau = Math.PI * 2
const unit = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => 1 - (1 - unit(x)) ** 3
const palette: Record<Effect, string> = {
  shot: '#ffb45d',
  blade: '#9ddfff',
  heal: '#48ffbc',
  shield: '#ffd274',
  charm: '#ff77c4',
  sheriff: '#91d8ff',
  don: '#ffd679',
  search: '#6cfff1',
  seal: '#fcab60',
  loss: '#d3ccd2',
}
const paths = {
  heart: new Path2D('M0 9 C-4 5 -12 -1 -8 -7 Q-4 -11 0 -6 Q4 -11 8 -7 C12 -1 4 5 0 9Z'),
  shield: new Path2D('M0 -66 Q24 -48 56 -46 Q63 25 0 67 Q-63 25 -56 -46 Q-24 -48 0 -66Z'),
  eye: new Path2D('M-70 0 Q0 -80 70 0 Q0 80 -70 0Z'),
}
const active = new WeakMap<HTMLElement, () => void>()
// A transient sibling of the webcam. Its CSS box follows the tile through
// layout transitions. No sampling of camera pixels and no idle render loop.
export function playEffect(tile: HTMLElement, kind: Effect, finished?: () => void) {
  active.get(tile)?.()
  const layer = document.createElement('canvas')
  const g = layer.getContext('2d')
  if (!g) {
    finished?.()
    return
  }
  const w = 400,
    h = 300
  const density = Math.min(
    2.5,
    Math.max(0.65, (tile.getBoundingClientRect().width * devicePixelRatio) / w),
  )
  layer.width = Math.round(w * density)
  layer.height = Math.round(h * density)
  g.scale(layer.width / w, layer.height / h)
  layer.setAttribute('aria-hidden', 'true')
  layer.className = 'table-fx'
  layer.dataset.effect = kind
  tile.append(layer)
  tile.dataset.impact = kind
  const start = performance.now()
  const color = palette[kind]
  const life = kind === 'shot' ? 2700 : kind === 'charm' ? 2650 : kind === 'seal' ? 1650 : 2180
  const dots = Array.from({ length: 52 }, () => ({
    x: Math.random(),
    y: Math.random(),
    z: Math.random(),
    a: Math.random() * tau,
  }))
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    layer.remove()
    delete tile.dataset.impact
    active.delete(tile)
  }
  active.set(tile, stop)
  function draw(c: CanvasRenderingContext2D, ms: number) {
    c.clearRect(0, 0, w, h)
    const t = ms / life
    const tail = unit((1 - t) * 4)
    const fade = tail * tail * (3 - 2 * tail)
    function glow(x: number, y: number, r: number, tint: string, alpha: number) {
      if (alpha <= 0) return
      const gradient = c.createRadialGradient(x, y, 0, x, y, r)
      gradient.addColorStop(0, tint)
      gradient.addColorStop(1, tint + '00')
      c.fillStyle = gradient
      c.globalAlpha = unit(alpha) * fade
      c.fillRect(x - r, y - r, r * 2, r * 2)
    }
    function line(points: number[], stroke: string, size: number, alpha = 1, fill?: string) {
      c.beginPath()
      c.moveTo(points[0], points[1])
      for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
      c.globalAlpha = unit(alpha) * fade
      if (fill) {
        c.fillStyle = fill
        c.fill()
      }
      c.lineWidth = size
      c.strokeStyle = stroke
      c.stroke()
    }
    function sparks(x: number, y: number, age: number, angle?: number) {
      if (age < 0 || age > 1) return
      c.globalCompositeOperation = 'lighter'
      for (const d of dots) {
        const a = angle === undefined ? d.a : angle + (d.x - 0.5) * 2
        const velocity = (0.24 + d.z) * 155
        const px = x + velocity * age * Math.cos(a)
        const py = y + velocity * age * Math.sin(a) + 115 * age * age
        line(
          [px, py, px - Math.cos(a) * 8 * d.y, py - Math.sin(a) * 8 * d.y - 14 * age * d.z],
          d.y > 0.7 ? '#fff6d9' : color,
          1.8 * d.x + 0.3,
          1 - age,
        )
      }
      c.globalCompositeOperation = 'source-over'
    }
    if (kind === 'shot' || kind === 'loss') {
      const x = 231,
        y = 133
      if (kind === 'shot') {
        const flash = unit(1 - ms / 200)
        if (flash) line([0, 24, x, y, 0, 0], '#fff7bb', 2, flash, '#ffcd7355')
        glow(x, y, 150, '#ffbe68', flash)
        glow(x, y, 65, '#fff9de', flash)
        sparks(x, y, ms / 750)
        // Glass fractures share branch points, with separate lit and shadow edges.
        for (let i = 0; i < 13; i++) {
          const d = dots[i],
            a = ((i + d.z * 0.6) * tau) / 13
          const u = Math.cos(a),
            v = Math.sin(a),
            r = (48 + d.y * 125) * ease(ms / 270)
          const mx = x + u * r * 0.4 + v * 7,
            my = y + v * r * 0.4 - u * 7
          const p = [
            x,
            y,
            x + u * 17,
            y + v * 17,
            mx,
            my,
            x + u * r * 0.67 - v * 3,
            y + v * r * 0.67 + u * 3,
            x + u * r,
            y + v * r,
          ]
          line(p, '#100c09', 2.6, 0.7)
          line(p, '#eafaff', 0.95, 0.87)
          line([mx, my, mx + (u + v) * r * 0.21, my + (v - u) * r * 0.21], '#c1d9eb', 0.75, 0.65)
        }
        const hole = dots
          .slice(0, 20)
          .flatMap((d, i) => [
            x + Math.cos((tau * i) / 20) * (8 + d.x * 9),
            y + Math.sin((tau * i) / 20) * (9 + d.y * 9),
          ])
        line(hole, '#eee1c8', 2.2, 1, '#0e0a09')
        glow(x, y, 15, '#000000', 1)
      }
      for (let i = 0; i < 23; i++) {
        const age = (t - i * 0.017) * 1.47
        if (age > 0)
          glow(
            x + Math.sin(age * 7 + i * 0.15) * 21 + age * 34,
            y - age * 170,
            9 + age * 51,
            '#efeae6',
            0.19 * (1 - age),
          )
      }
    } else if (kind === 'blade') {
      const end = ease(ms / 320)
      const x = 397 - end * 393,
        y = 4 + end * 292
      line([399, 1, 214, 132, 2, 299], '#060919', 12, end * 0.88)
      line([399, 1, 219, 134, 2, 299], color, 2, end)
      glow(x, y, 96, color, unit(1 - t * 2))
      line([397, 0, x, y, x + 27, y - 7, 397, 0], '#ffffff', 1, 1 - unit(ms / 640), '#edfaff')
      sparks(220, 130, (ms - 115) / 790, 2.28)
      for (const d of dots) {
        const xx = 30 + d.x * 340,
          yy = (400 - xx) * 0.75
        glow(xx, yy + (d.y - 0.42) * ease(t * 1.5) * 140, 2 + d.z * 21, '#03071b', (1 - t) * 0.87)
      }
    } else if (kind === 'charm') {
      c.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 62; i++) {
        const age = t - i * 0.0076
        if (age < 0) continue
        const a = age * 8.3
        glow(200 + 171 * Math.cos(a), 150 + 110 * Math.sin(a), 10 + i * 0.55, color, 0.3 - i * 0.004)
      }
      dots.slice(0, 20).forEach((d) => {
        const age = unit((t - d.y * 0.43) * 1.65)
        const a = d.a + age * 0.84
        const x = 200 + Math.cos(a) * (112 + d.x * 64),
          y = 191 + Math.sin(a) * 96 - age * 85
        glow(x, y, 40, '#ff4593', 0.29 * Math.sin(age * Math.PI))
        c.save()
        c.translate(x, y)
        c.rotate(0.45 * Math.sin(a * 4))
        const z = (0.42 + d.z) * Math.sin(age * Math.PI)
        c.scale(z, z)
        c.fillStyle = d.x > 0.45 ? '#ff5caa' : '#ffb9cd'
        c.globalAlpha = fade * 0.92
        c.fill(paths.heart)
        c.restore()
      })
      c.globalCompositeOperation = 'source-over'
    } else if (kind === 'seal') {
      sparks(200, 150, (ms - 340) / 870)
      glow(200, 150, 177, '#f29a4b', unit(1 - Math.abs(ms - 350) / 250) * 0.55)
    } else if (kind === 'shield' || kind === 'heal') {
      const shield = kind === 'shield'
      c.save()
      c.globalCompositeOperation = 'lighter'
      c.strokeStyle = '#9fffe0'
      c.shadowColor = '#13ffad'
      c.shadowBlur = 14
      for (let i = 0; i < 3; i++) {
        const k = ease((t - 0.11 * i) * 1.82)
        if (!k) continue
        c.globalAlpha = fade * (1 - k * 0.66)
        c.lineWidth = 3 - i * 0.75
        c.beginPath()
        c.roundRect(200 - 190 * k, 150 - 140 * k, 380 * k, 280 * k, 24 * k)
        c.stroke()
      }
      // The particle sprites already glow. Avoid 52 blurred, composited
      // shadow layers per frame, including particles which have expired.
      c.shadowBlur = 0
      dots.forEach((d) => {
        const age = (t - d.z * 0.36) * 1.5
        if (age <= 0 || age >= 1) return
        const x = d.x * 400 + 7 * Math.sin(age * 6 + d.a),
          y = 304 - age * (140 + 170 * d.y)
        glow(x, y, 4 + d.z * 4, color, Math.sin(age * Math.PI))
      })
      c.restore()
      glow(200, 150, 113, '#0cd790', 0.78 * ease(t * 6))
      c.save()
      c.translate(200, 150)
      const z = ease(t * 5) + 0.07 * Math.sin(t * 11) * (1 - t)
      c.scale(z, z)
      c.globalAlpha = fade
      c.strokeStyle = '#fff0ab'
      c.lineWidth = 4
      if (shield) {
        c.fillStyle = '#08785ed9'
        c.fill(paths.shield)
        c.stroke(paths.shield)
      }
      c.fillStyle = '#bfffe1'
      c.fillRect(-9, -30, 18, 60)
      c.fillRect(-30, -9, 60, 18)
      c.restore()
      if (shield) {
        const a = unit((ms - 340) / 300)
        if (a > 0 && a < 1) line([0, 0, 143, 116, 143 + 200 * a, 116 - 130 * a], '#fffdd4', 4, 1 - a)
        sparks(143, 116, (ms - 425) / 730, -0.94)
      }
    } else {
      const y = -60 + 420 * unit(t * 1.55)
      const band = c.createLinearGradient(0, y - 84, 0, y + 4)
      band.addColorStop(0, color + '00')
      band.addColorStop(1, color + 'aa')
      c.globalAlpha = fade
      c.fillStyle = band
      c.fillRect(0, y - 84, 400, 84)
      line([0, y, 400, y], '#fffeea', 3)
      glow(210, y, 150, color, 0.75)
      for (const d of dots) glow(d.x * 400, d.y * 300, 4, color, unit(1 - Math.abs(d.y * 300 - y) / 55))
      if (t > 0.25) {
        const k = ease((t - 0.25) * 4)
        glow(200, 150, 98, color, k * 0.58)
        c.save()
        c.translate(200, 150)
        c.scale(1, k)
        c.globalAlpha = fade * k
        c.fillStyle = '#09141cde'
        c.strokeStyle = color
        c.lineWidth = 4
        c.fill(paths.eye)
        c.stroke(paths.eye)
        if (kind === 'search') {
          // A medical scan is distinct from the Don's and sheriff's inspections.
          c.lineJoin = 'round'
          c.lineCap = 'round'
          c.shadowColor = color
          c.shadowBlur = 10
          const pulse = 0.8 + 0.22 * Math.cos(28 * t)
          line(
            [-47, 1, -25, 1, -16, -9, -8, 6, 2, -25 * pulse, 10, 20 * pulse, 19, -5, 24, 1, 47, 1],
            color,
            4,
            k,
          )
          c.restore()
          return
        }
        c.beginPath()
        c.arc(0, 0, 23, 0, tau)
        c.stroke()
        c.fillStyle = color
        c.beginPath()
        c.arc(0, 0, 12, 0, tau)
        c.fill()
        c.fillStyle = '#ffffff'
        c.beginPath()
        c.arc(5, -6, 5, 0, tau)
        c.fill()
        c.restore()
      }
    }
  }
  function tick(now: number) {
    if (!g || !layer.isConnected) return stop()
    if (now - start >= life) {
      stop()
      finished?.()
      return
    }
    draw(g, Math.max(0, now - start))
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return stop
}
