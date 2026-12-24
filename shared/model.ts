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
// Non-overlapping cells in the 5×5 studio atlas. The last cell is the presenter.
export const studioPortraits: Record<Role, number[]> = {
  civil: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  mafia: [10, 11, 12, 13],
  don: [14, 15, 16],
  sheriff: [17, 18],
  doctor: [19, 20],
  maniac: [21],
  escort: [22, 23],
}
export const phases = {
  LOBBY: 'Лобі',
  DEAL: 'Роздача ролей',
  DAY: 'Обговорення',
  BUZZ: 'Балаган',
  SPEECH: 'Промови',
  BEFORE_DEFENSE: 'Промови завершено',
  DEFENSE: 'Самозахист',
  FAREWELL: 'Прощальна промова',
  DECIDE: 'Час на рішення',
  VOTE: 'Голосування',
  RESULTS: 'Результати голосування',
  EXCLUSION: 'Виключення',
  DUEL: 'Перестрілка',
  MAFIA: 'Хід мафії',
  DON: 'Перевірка Дона',
  NIGHT_START: 'Місто засинає',
  SHERIFF: 'Перевірка шерифа',
  DOCTOR: 'Лікування',
  DOCTOR_CHECK: 'Пошук маніяка',
  MANIAC: 'Хід маніяка',
  ESCORT: 'Хід спокусниці',
  CHECK: 'Результат перевірки',
  // Keep the wire IDs for saved games. The night recap precedes the public wake-up.
  WAKE: 'Підсумки ночі',
  DAWN: 'Місто прокидається',
  GAME_OVER: 'Фінал',
}
export type Phase = keyof typeof phases
// Resolve a possible block before revealing a private inspection.
export const nightTurns: Phase[] = [
  'ESCORT',
  'MAFIA',
  'DON',
  'SHERIFF',
  'DOCTOR',
  'DOCTOR_CHECK',
  'MANIAC',
]
export const nights: Phase[] = ['NIGHT_START', ...nightTurns, 'CHECK']
export const introductions: Partial<Record<Phase, string>> = {
  ESCORT: 'Знайомство зі спокусницею',
  MAFIA: 'Знайомство з мафією',
  DON: 'Знайомство з Доном',
  SHERIFF: 'Знайомство з шерифом',
  DOCTOR: 'Знайомство з лікарем',
  MANIAC: 'Знайомство з маніяком',
}
export function phaseLabel(v: Pick<Game, 'phase' | 'speaker' | 'meeting' | 'outcome' | 'duel'>) {
  if (v.phase === 'RESULTS' && v.outcome?.ballot === undefined) return 'Рішення ведучого'
  if (v.phase === 'VOTE' && v.duel.length) return 'Переголосування'
  if (v.meeting) return introductions[v.phase] ?? phases[v.phase]
  if (v.phase === 'FAREWELL') return phases.FAREWELL + ' №' + v.speaker
  if (v.speaker && (v.phase === 'SPEECH' || v.phase === 'DEFENSE'))
    return (v.phase === 'SPEECH' ? 'Промова' : 'Самозахист') + ' гравця №' + v.speaker
  return phases[v.phase]
}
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
  LEFT: 'Вийшов з гри',
  DEAD: 'Вибув',
}
export type Status = keyof typeof statuses
export const finalStatuses = { ...statuses, ALIVE: 'Вижив', ELIMINATED_VOTE: 'Заголосований' }
export const qualities = {
  balance: 'Баланс · 480p / 720p',
  low: 'Економ · 180p / 720p',
  high: 'Максимум · 720p для всіх',
  stream: 'Стрім · 480p / 1080p',
  ultra: 'Ультра · 720p / 1080p',
}
export type Quality = keyof typeof qualities
export const fullHD = (quality?: Quality) => quality === 'stream' || quality === 'ultra'
export const barSizes = { small: 'Малий', medium: 'Середній', large: 'Великий' }
export const scenes = { 720: 1280, 768: 1366, 900: 1600, 1080: 1920, 1440: 2560, 2160: 3840 }
export const themes: Record<string, string> = {
  noir: 'Нуар · Портрети',
  lebiga: 'Лебіга · Студійний нуар',
  deco: 'Ар-деко · Золото',
  midnight: 'Опівніч · Неон',
  newyear: 'Новий рік · Зимова ніч',
  halloween: 'Гелловін · Місячне місто',
}
export const reactionLabels: Record<string, string> = {
  '👍': 'Схвалюю',
  '👎': 'Не схвалюю',
  '🤨': 'Сумніваюся',
  '🔎': 'Перевірити',
  '❓': 'Запитання',
  '👏': 'Оплески',
  '😂': 'Смішно',
  '😮': 'Здивування',
  '😢': 'Сумно',
  '❤️': 'Серце',
}
export const reactions = Object.keys(reactionLabels)
export const reactionDuration = 4000
export const reactionWait = 'Дочекайтесь завершення попередньої реакції'
export function reactionPhase(phase: Phase) {
  return [
    'DAY',
    'BUZZ',
    'SPEECH',
    'BEFORE_DEFENSE',
    'DEFENSE',
    'FAREWELL',
    'DECIDE',
    'VOTE',
    'RESULTS',
    'DUEL',
  ].includes(phase)
}
export function canSetImmunity(g: Pick<Game, 'phase' | 'outcome'>) {
  if (g.phase === 'RESULTS') return !!(g.outcome?.tie || g.outcome?.decide)
  return g.phase === 'EXCLUSION' || (g.phase !== 'FAREWELL' && reactionPhase(g.phase))
}
export function canReact(phase: Phase, player?: Player) {
  return (
    !!player?.seat &&
    alive(player) &&
    (reactionPhase(phase) || (phase !== 'NIGHT_START' && nights.includes(phase) && isMob(player.role)))
  )
}
export const opinions = {
  unsure: 'Сірий гравець',
  suspicious: 'Скоріше мафія',
  trusted: 'Скоріше мирний',
}
export type Mark = Role | keyof typeof opinions
export const marks = { ...roles, ...opinions }
export type CameraStyle = { mirror: boolean; zoom: number; x: number; y: number; fill: boolean }
export type ReactionData = { privateTeam?: boolean; value: string; targets?: number[] }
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
export const tiePolicies = {
  none: 'Ніхто не вибуває',
  all: 'Вибувають усі з найбільшою кількістю голосів',
  one: 'Вибуває один за рішенням ведучого',
}
export function voteDuration(s: Settings) {
  return s.sequential ? s.candidateSeconds : s.voteSeconds
}
export function preset(i = 0) {
  const { title, description, ...p } = presets[i]
  return {
    ...p,
    preset: i,
    quality: 'balance' as Quality,
    obsOnly1080: true,
    cardLayout: 'standard' as 'auto' | 'standard',
    obsBar: 'large' as keyof typeof barSizes,
    obsHeight: 1080 as keyof typeof scenes,
    voteSeconds: 5,
    sequential: false,
    candidateSeconds: 5,
    tiePolicy: 'none' as keyof typeof tiePolicies,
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
    obsNight: true,
    effects: true,
    sfx: true,
    music: false,
    compat: false,
  }
}
export type Settings = ReturnType<typeof preset>
export const customFormat = presets.length
// Formats describe the rules at the table. Keep the user's camera, OBS and sound preferences.
const gameFields = [
  'seats',
  'speech',
  'fouls',
  'peaceful',
  'reveal',
  'voteSeconds',
  'sequential',
  'candidateSeconds',
  'tiePolicy',
  'dayMode',
  'nightMode',
  'mustNominate',
  'allowPass',
  'selfHealLimit',
  'selfHeal',
] as const satisfies readonly (keyof Settings)[]
export function chooseFormat(s: Settings, i: number, custom?: Settings): Settings {
  const base = i === customFormat ? (custom ?? s) : preset(i)
  return {
    ...s,
    preset: i,
    roles: { ...base.roles },
    ...Object.fromEntries(gameFields.map((k) => [k, base[k]])),
  }
}
export function matchFormat(s: Settings): Settings {
  if (!presets[s.preset]) return { ...s, preset: customFormat }
  const base = preset(s.preset)
  const changed =
    gameFields.some((k) => s[k] !== base[k]) ||
    (Object.keys(base.roles) as (keyof Settings['roles'])[]).some((k) => s.roles[k] !== base.roles[k])
  return changed ? { ...s, preset: customFormat } : s
}
export interface Player {
  seat: number
  name: string
  status: Status
  fouls: number
  role?: Role
  portrait?: number
  mediaSeat?: number
  immune?: boolean
  muted?: boolean
  hidden?: boolean
  level?: number
}
export type Highlight =
  | { kind: 'nominate'; actor: number; target: number }
  | { kind: 'withdraw'; target: number }
  | { kind: 'ballot'; index: number }
  | { kind: 'status'; target: number; status: Status }
  | { kind: 'verdict' | 'peace' | 'restore' }
export interface Entry {
  hostOnly?: boolean
  highlight?: Highlight
  night?: number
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
  automatic?: number[]
  voters: number[]
  candidates: number[]
  votes: Record<number, number>
}
export interface NightMark {
  night: number
  phase: Phase
  target: number
  actors: number[]
  state: 'proposal' | 'choice' | 'confirmed'
  result?: string
}
export interface NightStep {
  actor: number
  target?: number
  kind: 'pick' | 'propose' | 'accept' | 'cancel' | 'clear'
}
export interface Game {
  obsStats?: boolean
  obsFinale?: boolean
  buzzAt?: number
  resultsHidden?: boolean
  turnDone?: boolean
  notice?: { actor: number; target: number; at: number }
  sunrise?: { at: number; victims: number[] }
  voteQueue?: number[]
  outcome?: { message: string; ballot?: number; tie?: boolean; decide?: number[]; selected?: number }
  nightSteps?: NightStep[]
  confirmed?: { phase: Phase; target: number; actors: number[]; at: number }
  draft?: number[]
  inspection?: Visit & { actor: number }
  ballots?: Ballot[]
  openFloor?: boolean
  interjection?: number
  restore?: Restore
  restored?: boolean
  streamer?: number
  first?: number
  nominatedBy?: Record<number, number>
  dealt?: { seat: number; at: number }[]
  dayPicks?: { actor: number; target: number }[]
  queue?: number[]
  meeting?: boolean
  nominated?: number
  reminder?: boolean
  passed?: boolean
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
  mvpResult?: { at: number; count: number; total: number }
  mvpPoll?: { round: number; candidates: number[]; votes: Record<number, number> }
  winner?: string
}
export type User = 'host' | 'play' | 'broadcast'
export interface View extends Omit<
  Game,
  'mvpPoll' | 'players' | 'night' | 'intel' | 'votes' | 'history' | 'lastHeal' | 'dayPicks' | 'dealt'
> {
  finaleRoles?: Record<number, Role>
  mvpBallot?: {
    round: number
    candidates: number[]
    voted?: number
    cast: number
    total: number
    canClose: boolean
  }
  dealCards?: { seat: number; role: Role; at: number; portrait?: number }[]
  proposals?: number[]
  resetAt?: number
  id: string
  me: number
  user: User
  settings: Settings
  codec: Codec
  serverTime: number
  players: (Player & { online: boolean; visible: boolean; mic: boolean; camera: boolean })[]
  intel: string[]
  history: Visit[]
  blocked?: boolean
  blockedActors: number[]
  nightMarks: NightMark[]
  targetsByActor?: Record<number, number[]>
  dealOptions?: Role[]
  winning?: boolean
  nextIssue?: string
  nextNight?: Phase
  nightSummary?: string[]
  votes: Record<number, number>
  actions: Record<number, number>
  actors: number[]
  targets: number[]
  historyWithdrawals?: { undo: number[]; redo: number[] }
  undo: boolean
  redo: boolean
  mediaError?: boolean
  publishing?: { mic: boolean; camera: boolean }
  broadcasting?: boolean
  frames?: Record<number, CameraStyle>
  saveError?: boolean
  locked?: boolean
  kicked?: number[]
}
export const dealDisplayMs = 3600
export const sunriseMs = 6000
export function nominationTaken(g: Pick<Game, 'nominees' | 'nominatedBy'>, seat: number) {
  return g.nominees.includes(seat)
}
export function canWithdraw(g: Pick<Game, 'phase' | 'duel' | 'nominees'>, seat: number) {
  return (
    ['SPEECH', 'BEFORE_DEFENSE', 'DEFENSE', 'DECIDE', 'EXCLUSION'].includes(g.phase) &&
    !g.duel.length &&
    g.nominees.includes(seat)
  )
}
export function nominationRequired(
  g: Pick<Game, 'phase' | 'first' | 'speaker' | 'players' | 'nominees' | 'nominatedBy'>,
  s: Settings,
) {
  return (
    g.phase === 'SPEECH' &&
    s.mustNominate &&
    g.speaker === g.first &&
    g.players.some((p) => p.seat === g.speaker && alive(p)) &&
    g.players.some((p) => p.seat && p.seat !== g.speaker && alive(p) && !nominationTaken(g, p.seat))
  )
}
export const isMob = (role?: Role) => role === 'don' || role === 'mafia'
export const alive = (p: Player) => p.status === 'ALIVE'
export function tieChoices(g: Pick<Game, 'outcome' | 'players'>) {
  return (
    g.outcome?.decide?.filter((n) => g.players.some((p) => p.seat === n && alive(p) && !p.immune)) ?? []
  )
}
export function canBuzz(g: Pick<Game, 'phase'>) {
  return g.phase === 'DAY'
}
export function speakingOrder(g: Pick<Game, 'players' | 'first'>) {
  const live = g.players.filter((p) => p.seat && alive(p)).map((p) => p.seat)
  const start = Math.max(
    0,
    live.findIndex((n) => n > (g.first ?? 0)),
  )
  return [...live.slice(start), ...live.slice(0, start)]
}
// Relate a button press to the step the host actually saw, including a changed night target.
export function stepId(
  g: Pick<
    Game,
    'phase' | 'speaker' | 'meeting' | 'turnDone' | 'day' | 'nightNumber' | 'queue' | 'outcome'
  >,
) {
  const step = [g.day, g.nightNumber ?? 0, g.phase, g.speaker, +!!g.meeting, +!!g.turnDone]
  // Distinguish the tie-break, the pending speeches and the completed result.
  if (g.phase === 'RESULTS') step.push(g.outcome?.selected ?? 0, ...(g.queue ?? []))
  return step.join('/')
}
export function onAirRoles(phase: Phase, s: Settings) {
  if (phase === 'GAME_OVER') return true
  return nights.includes(phase) || phase === 'WAKE' ? s.obsNight : s.spoilers
}
export function floorControl(phase: Phase) {
  return [
    'SPEECH',
    'BEFORE_DEFENSE',
    'DEFENSE',
    'FAREWELL',
    'DUEL',
    'DECIDE',
    'VOTE',
    'RESULTS',
  ].includes(phase)
}
export function hasFloor(g: Pick<Game, 'phase' | 'speaker' | 'duel'>, seat: number) {
  return g.phase === 'DUEL' ? g.duel.includes(seat) : g.speaker === seat
}
export function canAnnotate(v: View) {
  return (
    v.user === 'play' &&
    !['LOBBY', 'DEAL', 'GAME_OVER'].includes(v.phase) &&
    v.players.some((p) => p.seat === v.me && alive(p))
  )
}
export function inDiscussion(g: Pick<Game, 'phase' | 'obsFinale'>) {
  return g.phase === 'GAME_OVER' && g.obsFinale !== true
}
export function passLabel(phase: Phase) {
  return phase === 'MANIAC' ? 'Не вбивати' : 'Без пострілу'
}
export function talking(g: Game, seat: number, broadcast = false) {
  if (seat === 0) return true
  const p = g.players.find((x) => x.seat === seat)
  if (!p) return false
  if (broadcast && seat === g.streamer) return true
  if (p.muted) return false
  if (g.phase === 'GAME_OVER') return inDiscussion(g) || alive(p)
  if (!alive(p) || nights.includes(g.phase) || g.phase === 'DEAL') return false
  if (floorControl(g.phase)) return !!g.openFloor || g.interjection === seat || hasFloor(g, seat)
  switch (g.phase) {
    case 'LOBBY':
    case 'DAY':
    case 'BUZZ':
      return true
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
  if (!p) return false
  if (broadcast && seat === g.streamer) return true
  return (!p.hidden || (broadcast && alive(p))) && (alive(p) || inDiscussion(g))
}
export function canSee(g: Game, viewer: number, seat: number) {
  if (seat === 0) return true
  const p = g.players.find((x) => x.seat === seat)
  if (!p) return false
  if (inDiscussion(g) || (viewer === -1 && g.streamer === seat)) return true
  if (!alive(p)) return g.streamer === seat && viewer === seat
  if (g.phase === 'DEAL') return viewer === 0
  if (g.phase === 'WAKE') return viewer <= 0 || viewer === seat
  if (viewer <= 0 || viewer === seat || !nights.includes(g.phase)) return true
  return (
    ['MAFIA', 'DON'].includes(g.phase) &&
    [seat, viewer].every((n) => g.players.some((p) => p.seat === n && alive(p) && isMob(p.role)))
  )
}
export type Action = {
  roles?: Settings['roles']
  targets?: number[]
  step?: string
  type: string
  seat?: number
  target?: number
  value?: string | number | boolean
}
export type Act = (type: string, extra?: Omit<Action, 'type'>) => void
export type Links = {
  obsHeight?: Settings['obsHeight']
  id: string
  play: string
  host: string
  broadcast: string
}
export type Network = { domain: string; token: string; turn: string; username: string; password: string }
export type Health = {
  live: boolean
  url: string
  public: boolean
  local: boolean
  localOnly: boolean
  mediaPorts?: { tcp: number; udp: number }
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
