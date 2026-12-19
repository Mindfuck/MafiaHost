import React, { lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource/oswald/latin-600.css'
import '@fontsource/oswald/cyrillic-600.css'
import './style.css'
import { X } from 'lucide-react'
const Setup = lazy(() => import('./Setup'))
const Table = lazy(() => import('./Table'))
export function Brand() {
  return (
    <div className="brand">
      <img src="/hat.svg" alt="" />
      MAFIA<span>HOST</span>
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
          <button aria-label="Закрити" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
const [, mode, id] = location.pathname.split('/')
createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      <div className="center">
        <Brand />
      </div>
    }
  >
    {mode && mode !== 'setup' ? (
      <Table id={id} user={mode as 'host' | 'play' | 'broadcast'} />
    ) : (
      <Setup />
    )}
  </Suspense>,
)
