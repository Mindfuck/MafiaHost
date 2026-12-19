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
  BUZZ: 'Балаган',
  SPEECH: 'Промови',
  DEFENSE: 'Самозахист',
  VOTE: 'Голосування',
  DUEL: 'Перестрілка',
  MAFIA: 'Хід мафії',
  DON: 'Перевірка Дона',
  SHERIFF: 'Перевірка Шерифа',
  DOCTOR: 'Хід лікаря',
  MANIAC: 'Хід маніяка',
  ESCORT: 'Хід спокусниці',
  WAKE: 'Місто прокидається',
  DAWN: 'Підсумки ночі',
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
export const reactions = ['👍', '🤨', '🔎', '👏', '❓']
export const opinions = {
  unsure: 'Сірий гравець',
  suspicious: 'Скоріше мафія',
  trusted: 'Скоріше мирний',
}
export type Mark = Role | keyof typeof opinions
export const marks = { ...roles, ...opinions }
export type CameraStyle = { mirror: boolean; zoom: number; x: number; y: number; fill: boolean }
export type ReactionData = { value: string; targets?: number[] }
export type Restore = {
  day: number
  first?: number
  assignments: Record<number, { role?: Role; status?: Status }>
}
export const roleIcons: Record<Role, string> = {
  civil: '🕊️',
  mafia: '🔫',
  don: '🎩',
  sheriff: '⭐',
  doctor: '🩺',
  maniac: '🔪',
  escort: '🌹',
}
export const claims = Object.entries(roles).map(([r, label]) => roleIcons[r as Role] + ' ' + label)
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
    mustNominate: true,
    allowPass: true,
    selfHealLimit: 0,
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
  mediaSeat?: number
  muted?: boolean
  hidden?: boolean
  level?: number
}
export interface Entry {
  day: number
  phase: Phase
  text: string
}
export interface Visit {
  night: number
  phase: Phase
  target: number
  result: string
}
export interface Ballot {
  day: number
  revote: boolean
  voters: number[]
  candidates: number[]
  votes: Record<number, number>
}
export interface Game {
  ballots?: Ballot[]
  openFloor?: boolean
  interjection?: number
  restore?: Restore
  restored?: boolean
  streamer?: number
  first?: number
  firstNomination?: number
  queue?: number[]
  intro?: boolean
  nightNumber?: number
  history?: Record<number, Visit[]>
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
export interface View extends Omit<
  Game,
  'players' | 'night' | 'intel' | 'votes' | 'history' | 'lastHeal'
> {
  id: string
  me: number
  user: User
  settings: Settings
  codec: Codec
  serverTime: number
  players: (Player & { online: boolean; visible: boolean; mic: boolean; camera: boolean })[]
  intel: string[]
  history: Visit[]
  targetsByActor?: Record<number, number[]>
  dealOptions?: Role[]
  nextIssue?: string
  nextNight?: Phase
  nightSummary?: string[]
  votes: Record<number, number>
  actions: Record<number, number>
  actors: number[]
  targets: number[]
  undo: boolean
  redo: boolean
  reports?: import('./reports').ReportTarget
  mediaError?: boolean
  publishing?: { mic: boolean; camera: boolean }
  broadcasting?: boolean
  frames?: Record<number, CameraStyle>
  saveError?: boolean
  locked?: boolean
  kicked?: number[]
}
export const isMob = (role?: Role) => role === 'don' || role === 'mafia'
export const alive = (p: Player) => p.status === 'ALIVE'
export function canBuzz(g: Pick<Game, 'phase' | 'intro'>, s: Settings) {
  return g.phase === 'DAWN' || (g.phase === 'MAFIA' && !!g.intro && s.peaceful)
}
export function floorControl(phase: Phase) {
  return ['SPEECH', 'DEFENSE', 'DUEL', 'VOTE'].includes(phase)
}
export function hasFloor(g: Pick<Game, 'phase' | 'speaker' | 'duel'>, seat: number) {
  return g.phase === 'DUEL' ? g.duel.includes(seat) : g.speaker === seat
}
export function talking(g: Game, seat: number, broadcast = false) {
  if (seat === 0) return true
  const p = g.players.find((x) => x.seat === seat)
  if (!p || (p.muted && (!broadcast || !alive(p))) || g.phase === 'DEAL') return false
  if (!alive(p)) return g.streamer === seat && p.status !== 'ELIMINATED_DISCONNECT'
  if (g.phase === 'GAME_OVER') return true
  if (floorControl(g.phase)) return !!g.openFloor || g.interjection === seat || hasFloor(g, seat)
  switch (g.phase) {
    case 'LOBBY':
    case 'DAY':
    case 'BUZZ':
      return true
    case 'MAFIA':
    case 'DON':
      return isMob(p.role)
    default:
      return false
  }
}
// Keep the SFU identity stable when a host swaps seat numbers in the lobby.
export function mediaSeat(g: Pick<Game, 'players'>, seat: number) {
  return g.players.find((p) => p.seat === seat)?.mediaSeat ?? seat
}
export function seatForMedia(g: Game, id: number) {
  return id <= 0 ? id : (g.players.find((p) => (p.mediaSeat ?? p.seat) === id)?.seat ?? -2)
}
export function cameraAllowed(g: Game, seat: number, broadcast = false) {
  if (seat === 0) return true
  const p = g.players.find((x) => x.seat === seat)
  return (
    !!p &&
    (!p.hidden || (broadcast && alive(p))) &&
    g.phase !== 'DEAL' &&
    (alive(p) || (g.streamer === seat && p.status !== 'ELIMINATED_DISCONNECT'))
  )
}
export function canSee(g: Game, viewer: number, seat: number) {
  if (seat === 0) return true
  const p = g.players.find((x) => x.seat === seat)
  if (!p || g.phase === 'DEAL') return false
  if (!alive(p))
    return (
      g.streamer === seat && p.status !== 'ELIMINATED_DISCONNECT' && (viewer === -1 || viewer === seat)
    )
  if (viewer <= 0 || viewer === seat || !nights.includes(g.phase)) return true
  return (
    ['MAFIA', 'DON'].includes(g.phase) &&
    [seat, viewer].every((n) => g.players.some((p) => p.seat === n && alive(p) && isMob(p.role)))
  )
}
export type Action = {
  targets?: number[]
  type: string
  seat?: number
  target?: number
  value?: string | number | boolean
}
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
  tunnelState: 'local' | 'ready' | 'starting' | 'checking' | 'late' | 'stopped'
  settings: Settings
  network: Network
  issues: string[]
  recent?: Links
  saved?: (Links & { day: number; phase: Phase; count: number; at: number })[]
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
