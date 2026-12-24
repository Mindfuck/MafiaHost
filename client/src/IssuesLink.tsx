import { tr } from './i18n'
import { Bug } from 'lucide-react'

export function IssuesLink({ compact = false }: { compact?: boolean }) {
  const label = tr('Повідомити про проблему на GitHub Issues')
  return (
    <a
      className="button issues-link"
      href="https://github.com/Mindfuck/MafiaHost/issues"
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      aria-label={label}
    >
      <Bug />
      {!compact && <span>{label}</span>}
    </a>
  )
}
