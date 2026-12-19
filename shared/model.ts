import presets from './presets.json'
export { presets }
export const roles = {
  civil: 'Мирний',
  mafia: 'Мафія',
  don: 'Дон',
  sheriff: 'Шериф',
  doctor: 'Лікар',
  maniac: 'Маніяк',
  escort: 'Спокусниця',
}
export type Role = keyof typeof roles
export const phases = {
  LOBBY: 'Лобі',
  DEAL: 'Роздача ролей',
  DAY: 'Обговорення',
  SPEECH: 'Промови',
  VOTE: 'Голосування',
  DUEL: 'Перестрілка',
  MAFIA: 'Хід мафії',
  DON: 'Перевірка Дона',
  SHERIFF: 'Перевірка Шерифа',
  DOCTOR: 'Хід лікаря',
  MANIAC: 'Хід маніяка',
  ESCORT: 'Хід спокусниці',
  DAWN: 'Світанок',
  GAME_OVER: 'Фінал',
}
export type Phase = keyof typeof phases
export const nights: Phase[] = ['MAFIA', 'DON', 'SHERIFF', 'DOCTOR', 'MANIAC', 'ESCORT']
export const modes = {
  AUTO: 'Гравці обирають',
  HOST_ASSISTED: 'Підтвердження гравцем',
  HOST_MANUAL: 'Вручну ведучим',
}
export type Mode = keyof typeof modes
export const statuses = {
  ALIVE: 'У грі',
  ELIMINATED_NIGHT: 'Вбито вночі',
  ELIMINATED_VOTE: 'Вибув за голосами',
  ELIMINATED_FOULS: 'Дискваліфікація',
  ELIMINATED_DISCONNECT: 'Розрив зв’язку',
  DEAD: 'Вибув',
}
export type Status = keyof typeof statuses
export const qualities = { balance: 'Баланс', low: 'Економ', high: 'Максимум' }
export const reactions = ['👍', '🤨', '🔎', '👏']
export type Codec = 'av1' | 'vp9' | 'h264'
export function preset(i = 0) {
  const { title, description, ...p } = presets[i]
  return {
    ...p,
    preset: i,
    quality: 'balance' as keyof typeof qualities,
    dayMode: 'AUTO' as Mode,
    nightMode: 'AUTO' as Mode,
    fouls: 4,
    repeatHeal: false,
    selfHeal: true,
    theme: 'noir',
    accent: '#f0444d',
    logo: '',
    spoilers: false,
    effects: true,
    sfx: true,
    music: true,
    compat: false,
  }
}
export type Settings = ReturnType<typeof preset>
export interface Player {
  seat: number
  name: string
  status: Status
  fouls: number
  role?: Role
}
export interface Entry {
  day: number
  phase: Phase
  text: string
}
export interface Game {
  players: Player[]
  phase: Phase
  day: number
  speaker: number
  nominees: number[]
  duel: number[]
  votes: Record<number, number>
  night: Partial<Record<Phase, Record<number, number>>>
  pending: Record<number, number>
  intel: Record<number, string[]>
  lastHeal?: number
  timer: { seconds: number; end: number }
  log: Entry[]
  mvp?: number
  winner?: string
}
export type User = 'host' | 'play' | 'broadcast'
export interface View extends Omit<Game, 'players' | 'night' | 'intel' | 'votes'> {
  id: string
  me: number
  user: User
  settings: Settings
  codec: Codec
  serverTime: number
  players: (Player & { online: boolean; visible: boolean; mic: boolean })[]
  intel: string[]
  votes: Record<number, number>
  actions: Record<number, number>
  actors: number[]
  targets: number[]
  undo: boolean
  redo: boolean
  reports?: import('./reports').ReportTarget
  mediaError?: boolean
  locked?: boolean
  kicked?: number[]
}
export const isMob = (role?: Role) => role === 'don' || role === 'mafia'
export const alive = (p: Player) => p.status === 'ALIVE'
export function talking(g: Game, seat: number) {
  if (seat === 0) return true
  const p = g.players.find((x) => x.seat === seat)
  if (!p) return false
  if (g.phase === 'GAME_OVER') return true
  if (!alive(p)) return false
  switch (g.phase) {
    case 'LOBBY':
    case 'DAY':
      return true
    case 'SPEECH':
      return seat === g.speaker
    case 'DUEL':
      return g.duel.includes(seat)
    case 'MAFIA':
    case 'DON':
      return isMob(p.role)
    default:
      return false
  }
}
export function canSee(g: Game, viewer: number, seat: number) {
  if (viewer <= 0 || seat === 0 || viewer === seat || !nights.includes(g.phase)) return true
  return (
    ['MAFIA', 'DON'].includes(g.phase) &&
    [seat, viewer].every((n) => g.players.some((p) => p.seat === n && alive(p) && isMob(p.role)))
  )
}
export type Action = { type: string; seat?: number; target?: number; value?: string | number | boolean }
export type Links = { id: string; play: string; host: string; broadcast: string }
export type Network = { domain: string; token: string; turn: string; username: string; password: string }
export type Health = {
  reports: import('./reports').ReportConfig
  live: boolean
  url: string
  public: boolean
  local: boolean
  localOnly: boolean
  tunnel: boolean
  settings: Settings
  network: Network
  issues: string[]
  recent?: Links
  port: number
  themes: string[]
}

export interface UpdateInfo {
  current: string
  tag?: string
  available: boolean
  notes: string
  portable: boolean
  verified: boolean
  progress: number
  status: 'idle' | 'checking' | 'downloading' | 'preparing' | 'restarting'
  message: string
  connected: number
}
