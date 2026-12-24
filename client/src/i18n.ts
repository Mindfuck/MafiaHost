import { useSyncExternalStore } from 'react'
import english from './en.json'

const storage = 'mafia-language'
const initial =
  typeof window === 'undefined'
    ? null
    : new URLSearchParams(location.search).get('lang') || localStorage.getItem(storage)
let locale = initial === 'en' ? 'en' : 'uk'
const listeners = new Set<() => void>()
function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}
// Subscribe once at each page root. Changing language never reloads the room,
// tears down a media track, or replaces a seat or the wizard draft.
export function useLanguage() {
  return useSyncExternalStore(subscribe, () => locale)
}
export function setLanguage(next: 'uk' | 'en') {
  locale = next
  localStorage.setItem(storage, next)
  const url = new URL(location.href)
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', next)
    history.replaceState(history.state, '', url)
  }
  for (const update of listeners) update()
}
export function sceneLink(link: string) {
  if (!link || locale !== 'en') return link
  const url = new URL(link, location.href)
  url.searchParams.set('lang', 'en')
  return url.href
}

const dictionary: Readonly<Record<string, string>> = english
// Only translate application strings at display time. Keep roles, actions,
// votes, names and saved game data in their original wire format.
export function tr(text: string) {
  if (locale !== 'en' || !text) return text
  const key = text.trim()
  return Object.hasOwn(dictionary, key) ? text.replace(key, () => dictionary[key]) : text
}

// Saved audit entries contain formatted Ukrainian labels. Translate the fixed
// parts of these entries, protecting the name fields even if they match a label.
const labels = new Map<string, string>()
for (const [key, value] of Object.entries(dictionary)) {
  if (key.length < 100) labels.set(key.toLowerCase(), value)
}
const fragments = new RegExp(
  '(?<![а-яіїєґ])(?:' +
    [...labels.keys()]
      .sort((a, b) => b.length - a.length)
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|') +
    ')(?![а-яіїєґ])',
  'giu',
)
export function englishMessage(text: string) {
  if (Object.hasOwn(dictionary, text)) return dictionary[text]
  const match =
    /^(Вибуває №\d+ · )(.+)$|^(№\d+ · )(.+)( — [^—]+)$|^(MVP · №\d+ · )(.+)( · \d+ з \d+)$/.exec(text)
  const render = (part: string) =>
    part.replace(fragments, (label) => labels.get(label.toLowerCase()) || label)
  return match
    ? render(match[1] || match[3] || match[6]) +
        (match[2] || match[4] || match[7]) +
        render(match[5] || match[8] || '')
    : render(text)
}
export function gameText(text: string) {
  return locale === 'en' ? englishMessage(text) : text
}
