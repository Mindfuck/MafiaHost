import { tr } from './i18n'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { Radio, Sparkles } from 'lucide-react'
import { barSizes, scenes, themes, type Settings } from '../../shared/model'
import { Select } from './Select'

export function SceneSettings({
  settings: s,
  available,
  change,
}: {
  settings: Settings
  available?: string[]
  change: (key: 'theme' | 'cardLayout' | 'obsHeight' | 'obsBar', value: string | number) => void
}) {
  const choices = available ?? [...new Set([...Object.keys(themes), s.theme])]
  return (
    <div className="scene-settings">
      <label>
        {tr('Тема')}
        <Select
          aria-label={tr('Тема')}
          value={s.theme}
          onChange={(e) => change('theme', e.target.value)}
        >
          {choices.map((t) => (
            <option key={t} value={t}>
              {Object.hasOwn(themes, t) ? tr(themes[t]) : t}
            </option>
          ))}
        </Select>
      </label>
      {s.theme === 'lebiga' && (
        <div className="studio-preview">
          <img src="/assets/themes/lebiga/brand.webp" alt="" />
          <div>
            <strong>{tr('Мафія · Студійний нуар')}</strong>
            <small>
              {tr(
                'Неофіційна тема з портретами Лебіги та гостей його ефірів. По два образи для кожної ролі.',
              )}
            </small>
          </div>
        </div>
      )}
      {(s.theme === 'newyear' || s.theme === 'halloween') && (
        <div className="season-preview" data-theme={s.theme} aria-hidden="true">
          <Sparkles />
          {s.theme === 'newyear' ? tr('Новий рік') : tr('Гелловін')}
        </div>
      )}
      <label>
        {tr('Картки за загальним столом')}
        <Select
          aria-label={tr('Картки за загальним столом')}
          value={s.cardLayout}
          onChange={(e) => change('cardLayout', e.target.value)}
        >
          <option value="wide">{tr('Стандартні · 16:9')}</option>
          <option value="standard">{tr('Класичні · 4:3')}</option>
          <option value="auto">{tr('Адаптивні · на весь стіл')}</option>
        </Select>
        <small>
          {tr(
            'У пульті всі картки рівноправні. У гравців та OBS речник займає до чотирьох місць. Адаптивний режим змінює пропорції, щоб заповнити екран.',
          )}
        </small>
      </label>
      <div className="row">
        <Radio />
        <strong>{tr('Сцена OBS')}</strong>
      </div>
      <div className="scene-fields">
        <label>
          {tr('Роздільна здатність')}
          <Select
            aria-label={tr('Роздільна здатність сцени OBS')}
            value={s.obsHeight}
            onChange={(e) => change('obsHeight', Number(e.target.value))}
          >
            {Object.entries(scenes).map(([height, width]) => (
              <option value={height} key={height}>
                {height === '1440' ? '2K · ' : height === '2160' ? '4K · ' : ''}
                {height}p ({width}×{height})
              </option>
            ))}
          </Select>
        </label>
        <label>
          {tr('Верхній бар')}
          <Select
            aria-label={tr('Верхній бар OBS')}
            value={s.obsBar}
            onChange={(e) => change('obsBar', e.target.value)}
          >
            {Object.entries(barSizes).map(([value, name]) => (
              <option value={value} key={value}>
                {tr(name)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <small>
        {tr('У Browser Source задайте ')}
        {scenes[s.obsHeight]} × {s.obsHeight}
        {tr('. Для телевізора виберіть розмір його екрана. Якість камер налаштовується окремо.')}
      </small>
      {s.obsHeight > 1080 && (
        <small className="profile-warning">
          {tr(
            'Вищі роздільні здатності покращують чіткість інтерфейсу й перекодування на YouTube, але збільшують навантаження на GPU та потребують вищого бітрейту (Upload). Не забудьте змінити ширину й висоту в Browser Source в OBS',
          )}
        </small>
      )}
    </div>
  )
}

// The scene has a native pixel size, independent of the source videos.
// Fit previews of other aspect ratios without cropping. CSS zoom lays out
// text and SVGs at output resolution rather than blowing up a bitmap.
export function BroadcastViewport({
  height,
  children,
}: {
  height: keyof typeof scenes
  children: ReactNode
}) {
  const width = scenes[height]
  const [fit, setFit] = useState(1)
  useLayoutEffect(() => {
    function resize() {
      setFit(Math.min(innerWidth / width, innerHeight / height))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [width, height])
  return (
    <div className="broadcast-viewport">
      <div
        className="native-scene"
        style={{ width, height, zoom: fit }}
        data-resolution={width + 'x' + height}
      >
        <div className="scene-content" style={{ zoom: height / 1080, width: (width * 1080) / height }}>
          {children}
        </div>
      </div>
    </div>
  )
}

export function SeasonTrim({ theme }: { theme: string }) {
  if (theme !== 'newyear' && theme !== 'halloween') return null
  return (
    <svg aria-hidden="true" className="season-trim" viewBox="0 0 230 56" style={{ width: 'auto' }}>
      {theme === 'newyear' ? (
        <>
          <path d="M0 1Q115 46 230 1" stroke="currentColor" fill="none" strokeWidth="1.4" />
          {[24, 54, 84, 115, 146, 176, 206].map((x, i) => {
            const y = 23.5 - 22.5 * ((x - 115) / 115) ** 2
            return (
              <g key={x} transform={'translate(' + x + ' ' + y + ')'}>
                <path d="M0 0v6" stroke="currentColor" />
                <circle cy="10" r={i % 2 ? 6 : 4.5} fill={['#ffd57c', '#ee5960', '#9fe2d7'][i % 3]} />
                <circle cx="-1.5" cy="8" r="1.5" fill="white" />
              </g>
            )
          })}
        </>
      ) : (
        <>
          <circle cx="112" cy="24" r="18" fill="currentColor" />
          {[
            [52, 20, -15, 1],
            [120, 21, 10, 0.72],
            [176, 32, 14, 0.76],
          ].map(([x, y, r, s], i) => (
            <path
              key={x}
              transform={'translate(' + x + ' ' + y + ') rotate(' + r + ') scale(' + s + ')'}
              fill={i === 1 ? '#190e29' : '#c694e9'}
              d="M0 3q-10-12-31-10 10 5 9 15 8-5 12 2 5-3 10 7 5-10 10-7 4-7 12-2-1-10 9-15Q10-9 0 3"
            />
          ))}
        </>
      )}
    </svg>
  )
}
