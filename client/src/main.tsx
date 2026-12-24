import React, { lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource/oswald/latin-600.css'
import '@fontsource/oswald/cyrillic-600.css'
import './style.css'
import './noir.css'
import { X } from 'lucide-react'
const Preview = lazy(() => import('./Preview'))
const preview = new URLSearchParams(location.search).get('preview') === 'noir'
const Setup = lazy(() => import('./Setup'))
const Table = lazy(() => import('./Table'))
export function Brand({ theme }: { theme?: string } = {}) {
  const hat =
    theme === 'lebiga'
      ? '/assets/themes/lebiga/brand.webp'
      : theme === 'newyear' || theme === 'halloween'
        ? '/assets/seasons/' + theme + '-hat.svg'
        : '/hat.svg'
  return (
    <div className="brand">
      <img src={hat} alt="" />
      Мафія
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [close])
  return (
    <div className="cover" onClick={close}>
      <section
        role="dialog"
        aria-label={title}
        className="modal box"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row between">
          <h2>{title}</h2>
          <button className="modal-close" aria-label="Закрити" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
const [, mode, id] = location.pathname.split('/')
const titles: Record<string, string> = { play: 'Гравець', host: 'Ведучий', broadcast: 'ОБС стрім' }
document.title = preview ? 'Нуар · Перегляд ефектів' : (titles[mode] || 'Майстер запуску') + ' · Мафія'
createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      <div className="center">
        <Brand />
      </div>
    }
  >
    {preview ? (
      <Preview />
    ) : mode && mode !== 'setup' ? (
      <Table id={id} user={mode as 'host' | 'play' | 'broadcast'} />
    ) : (
      <Setup />
    )}
  </Suspense>,
)
