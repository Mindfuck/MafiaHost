import { useEffect, useState } from 'react'
import { Check, Copy, Globe, QrCode, RefreshCw, Undo2 } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { api } from './setupApi'

import type { Links } from '../../shared/model'

export function RotateGuests({ rotate, disabled }: { rotate: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (
          confirm(
            'Замінити гостьове посилання? Старі запрошення й невикористані посилання повернення перестануть діяти. Учасники збережуть свої місця.',
          )
        )
          rotate()
      }}
    >
      <RefreshCw />
      Замінити посилання для гостей
    </button>
  )
}

type Access = {
  links: Links
  available: boolean
  enabled: boolean
  claimed: boolean
  online: boolean
  url?: string
}

export function HostAccess({
  id,
  onReturn,
  onLinks,
  displaced = false,
}: {
  id: string
  onReturn?: (host: string) => void
  onLinks?: (links: Links) => void
  displaced?: boolean
}) {
  const [access, setAccess] = useState<Access>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, notify] = useState('')
  const [offline, setOffline] = useState(false)
  const [qr, showQR] = useState(false)
  const [copied, setCopied] = useState(false)
  // The local wizard may stay open while another device takes or leaves the desk.
  useEffect(() => {
    if (busy) return
    let active = true
    let timer: number
    async function refresh() {
      try {
        const next: Access = await api('host-access', { id, action: 'status' })
        if (!active) return
        setAccess(next)
        setOffline(false)
      } catch {
        if (active) setOffline(true)
      }
      if (active) timer = window.setTimeout(refresh, 5000)
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [id, busy])
  useEffect(() => {
    showQR(false)
    setCopied(false)
  }, [access?.url])

  useEffect(() => {
    if (access) onLinks?.(access.links)
  }, [access, onLinks])

  async function update(action: 'invite' | 'revoke' | 'rotateGuests' | 'rotateHost') {
    if (
      action === 'rotateHost' &&
      !confirm(
        'Замінити посилання ведучого? Старі посилання на локальний і віддалений пульти стануть недійсними. Запрошеного ведучого буде відключено.',
      )
    )
      return
    const reclaim = action === 'revoke' && access?.claimed
    if (
      action === 'revoke' &&
      !confirm('Відкликати посилання? Запрошений ведучий втратить доступ до цієї кімнати.')
    )
      return
    notify('')
    setBusy(true)
    setError('')
    try {
      const next: Access = await api('host-access', { id, action })
      setAccess(next)
      if (action === 'rotateHost') notify('Посилання ведучого замінено.')
      if (action === 'rotateGuests') notify('Запрошення оновлено. Скопіюйте нове посилання для гостей.')
      if (reclaim) onReturn?.(next.links.host)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const url = access?.url
  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Скопіюйте приватне посилання для ведучого', url)
    }
  }
  return (
    <section className="host-access" aria-label="Віддалений пульт">
      <strong>
        <Globe />
        Віддалений пульт
      </strong>
      {access && (
        <>
          <small role="status">
            {access.claimed
              ? access.online
                ? 'Запрошений ведучий керує грою.'
                : 'Ведучий офлайн. Доступ для повторного входу збережено.'
              : displaced
                ? 'Пульт знову доступний на цьому комп’ютері.'
                : access.available
                  ? 'Керування перейде, коли ведучий відкриє посилання. Ваш пульт відключиться, гра продовжиться.'
                  : 'Для передачі пульта потрібна публічна HTTPS-адреса гри.'}
          </small>
          {url && (
            <small>
              Лише для довіреної людини. За посиланням видно всі ролі й можна керувати партією до
              відкликання доступу.
            </small>
          )}
          <div className="access-actions">
            {displaced && !access.claimed && (
              <button onClick={() => onReturn?.(access.links.host)}>Відкрити мій пульт</button>
            )}
            {!displaced && access.available && !access.enabled && (
              <button disabled={busy} onClick={() => void update('invite')}>
                Створити приватне посилання
              </button>
            )}
            {url && (
              <>
                <button onClick={() => void copy()} disabled={busy}>
                  {copied ? <Check /> : <Copy />}
                  {copied ? 'Скопійовано' : 'Копіювати посилання'}
                </button>
                <button
                  title="QR-код віддаленого пульта"
                  aria-expanded={qr}
                  disabled={busy}
                  onClick={() => showQR(!qr)}
                >
                  <QrCode />
                </button>
              </>
            )}
            <button disabled={busy} onClick={() => void update('rotateHost')}>
              <RefreshCw />
              Замінити посилання ведучого
            </button>
            {access.enabled && (
              <button disabled={busy} onClick={() => void update('revoke')}>
                <Undo2 />
                {access.claimed ? 'Повернути пульт собі' : 'Відкликати посилання'}
              </button>
            )}
          </div>
          {onLinks && (
            <div className="access-actions">
              <RotateGuests disabled={busy} rotate={() => void update('rotateGuests')} />
            </div>
          )}
          {notice && <small role="status">{notice}</small>}
          {url && qr && (
            <div className="room-qr">
              <QRCodeSVG
                value={url}
                marginSize={4}
                size={448}
                level="M"
                title="Приватний QR-код ведучого"
              />
              <small>Не показуйте код у трансляції або гравцям.</small>
            </div>
          )}
        </>
      )}
      {offline && <small role="alert">Не вдалося перевірити доступ. Повторюємо спробу…</small>}
      {error && <small role="alert">{error}</small>}
    </section>
  )
}
