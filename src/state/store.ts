import { create } from 'zustand'
import type { GameDb } from '../data/db'
import { loadGameDb } from '../data/db'
import type { VariantSelection } from '../data/resolve'
import { fillMissileFlags, resolveCard } from '../data/resolve'
import type { CardModel, CardStyle } from '../card/model'
import { chooseModOption, emptyCard, normalizeCard } from '../card/model'
import { gameModSlots, makeGameSlotsCustom } from '../data/gameMods'
import type { LogModel } from '../log/logModel'
import { emptyLog, emptyLogEntry, logUnitFromCard } from '../log/logModel'
import type { SavedCard } from './savedCards'
import { loadSavedCards, parseSavedCardFile, persistSavedCards, serializeSavedCard } from './savedCards'
import type { CloudCardMeta } from '../cloud/cloudCards'
import {
  CloudConflictError,
  createCloudCard,
  deleteCloudCard,
  getCloudCard,
  listCloudCards,
  moveCloudCard,
  updateCloudCard,
} from '../cloud/cloudCards'
import { compressCardImages } from '../cloud/compressImages'
import { exportSavedCardJson } from '../export/exportJson'
import { CloudAuthError, CloudHttpError, CloudMissingTableError } from '../cloud/rest'
import type { Account, LoginResult, RegisterInput, RegisterResult } from '../auth/auth'
import {
  currentAccount,
  isLoggedIn,
  login as serverLogin,
  logout as forgetLogin,
  onLoginExpired,
  register as serverRegister,
  rememberAccount,
} from '../auth/auth'
import type { PasswordChangeResult, Team } from '../cloud/account'
import { changePassword as serverChangePassword, fetchMe, myTeams, saveDisplayName } from '../cloud/account'
import type { SpecInput, SpecRow } from '../cloud/specs'
import { listSpecs, setCardSpecs as serverSetCardSpecs } from '../cloud/specs'
import type { Space } from '../cloud/spaces'
import { memberTeams, rememberedSpace, rememberSpace, spaceTeam, validSpace } from '../cloud/spaces'
import type { UiStringKey } from '../ui/i18n'

/** result line shown next to the online actions */
export interface CloudNotice {
  kind: 'ok' | 'error'
  key: UiStringKey
  /** raw error text appended to the message */
  detail?: string
}

export type Lang = 'eng' | 'chi'
/** which page is showing: the arsenal, the card maker (unit card, or its
 *  kill-log editor), the card library (#library), the custom
 *  specializations (#specs), the account management page (#admin) or a
 *  game unit's details (#unit=…) */
export type View = 'units' | 'card' | 'log' | 'library' | 'specs' | 'decks' | 'admin' | 'unit' | 'tier'

/** the unit the details page shows: a game unit and the options chosen in
 *  its modifications (an option names its modification) */
export interface DetailsRef {
  unitId: number
  options: number[]
}

/** #unit=<unit id>[,<option id>…] */
export function detailsFromHash(hash: string): DetailsRef | null {
  const m = /^#unit=(\d+)((?:,\d+)*)$/.exec(hash)
  if (!m) return null
  return { unitId: Number(m[1]), options: m[2] ? m[2].slice(1).split(',').map(Number) : [] }
}

export function detailsHash(ref: DetailsRef): string {
  return `#unit=${[ref.unitId, ...ref.options].join(',')}`
}
/** the card maker's two workspaces */
export type WorkView = 'card' | 'log'

/** the page an address opens: …/BA-Forge/ is the arsenal, #maker the card
 *  maker (card or kill log), #library, #specs (formerly #china), #decks
 *  (#decks=… a shared battlegroup), #admin */
export function viewFromHash(hash: string): View | null {
  if (hash === '#specs' || hash === '#china') return 'specs'
  if (hash === '#decks' || hash.startsWith('#decks=')) return 'decks'
  if (hash === '#library') return 'library'
  if (hash === '#maker') return 'card'
  if (hash === '#admin') return 'admin'
  // the tier lists: no link leads there (…/BA-Forge/tier/ comes here)
  if (hash === '#tier') return 'tier'
  if (detailsFromHash(hash)) return 'unit'
  if (hash === '' || hash === '#' || hash === '#units') return 'units'
  return null
}

/** unsaved edits of a specialization and the version they started from */
export interface SpecDraft {
  value: SpecInput
  version: number
}

interface AppState {
  db: GameDb | null
  loadError: string | null
  /** language of the UI and of the card text (labels, types, trajectories…
   *  from the game's own language files; names stay as in game). Chinese by
   *  default; the last choice is remembered in this browser. */
  lang: Lang
  selectedUnitId: number | null
  selection: VariantSelection
  compact: boolean
  /** card presentation: the current in-game style ('new') or the previous
   *  card style ('legacy'). Pure display toggle — the model already carries
   *  everything both styles need. */
  style: CardStyle
  editMode: boolean
  /** current page */
  view: View
  /** what the card maker shows when it is opened again: card or kill log */
  workView: WorkView
  /** the kill-log editor's model (edits live here, parallel to `card`) */
  log: LogModel
  /** the card as displayed; starts as the resolved model, then absorbs edits */
  card: CardModel | null
  /** the card as it was opened or last saved: what Reset goes back to */
  baseline: CardModel | null
  /** the displayed card has manual edits that a re-resolve would discard */
  dirty: boolean
  /** undo / redo history stacks for the active card and kill log */
  cardPast: CardModel[]
  cardFuture: CardModel[]
  logPast: LogModel[]
  logFuture: LogModel[]
  /** colorKey of the last-focused editable text; the ColorPanel recolors it */
  colorTarget: string | null
  /** card-switch action awaiting "discard edits?" confirmation */
  pendingAction: (() => void) | null
  /** cards older versions of the site saved in this browser */
  savedCards: SavedCard[]

  /** online library entries the account can see (metadata only), newest first */
  cloudCards: CloudCardMeta[]
  /** the library list is being fetched */
  cloudListing: boolean
  /** an online save/load/delete is running */
  cloudBusy: boolean
  cloudNotice: CloudNotice | null
  /** the online entry the displayed card came from, so Save updates it in
   *  place (version guards against overwriting someone else's newer save) */
  cloudLinked: { id: string; version: number } | null

  /** the logged-in account (null when logged out, and briefly for a login
   *  remembered from before accounts had names) */
  account: Account | null
  /** logged in (src/auth); the library and specializations pages need it */
  authed: boolean
  /** the server turned the remembered login down (it expired, the password
   *  was changed elsewhere, the account was deleted); the login form says so */
  loginExpired: boolean
  /** the password used to log in is shorter than new ones may be; the
   *  account dialog suggests changing it */
  weakPassword: boolean
  /** the login/register dialog, opened from the header */
  authDialog: 'login' | 'register' | null
  /** the account dialog (name, password, teams) */
  accountDialog: boolean

  /** the teams the account is in (the super administrator: all teams) */
  teams: Team[]
  /** where the library and the specializations page look */
  space: Space
  /** the team a card not yet in the library will be uploaded to (null = the
   *  account's own space) */
  saveSpace: number | null

  /** the specializations the account can see (null until loaded) */
  specs: SpecRow[] | null
  specsLoading: boolean
  specsNotice: CloudNotice | null
  /** specializations picked for the displayed card before it is uploaded;
   *  the upload puts it into them */
  pendingSpecIds: number[]
  /** a card's specializations are being saved */
  specBusy: boolean
  /** unsaved edits of specializations, with the version each started from —
   *  kept here so they survive a trip to another page */
  specDrafts: Record<number, SpecDraft>
  /** the page the card maker's back button returns to (set when a card was
   *  opened there from another page) */
  returnView: View | null
  /** what the unit details page shows, and the page its back button returns to */
  details: DetailsRef | null
  detailsReturn: View
  /** the specialization the specializations page shows */
  specSelected: number | null

  load(): Promise<void>
  setLang(lang: Lang): Promise<void>
  selectUnit(unitId: number | null): void
  selectOption(modificationId: number, optionId: number): void
  setCompact(compact: boolean): void
  setStyle(style: CardStyle): void
  setEditMode(on: boolean): void
  setView(view: View): void
  /** open a game unit (with these modification choices) in the card maker,
   *  after the unsaved-edits check */
  openInMaker(unitId: number, selection: VariantSelection, returnTo?: View): void
  /** open an online card in the card maker, after the unsaved-edits check */
  openCloudInMaker(id: string, returnTo?: View): void
  /** show a game unit's details page (with these modification choices) */
  openDetails(unitId: number, selection: VariantSelection, returnTo?: View): void
  /** change what the details page shows (another option, the address) */
  setDetails(ref: DetailsRef): void
  /** start an empty custom card in the card maker */
  newBlankCard(): void
  /** open a card from an exported .json file in the card maker (not linked
   *  to any online entry; saving uploads it as a new card) */
  openCardFile(entry: SavedCard): void
  /** pick an option of a custom modification slot; the cost follows */
  selectCardMod(slot: number, option: number): void
  setColorTarget(key: string | null): void
  /** apply a partial or full replacement of the displayed card */
  updateCard(mutate: (card: CardModel) => void): void
  /** mutate the kill-log model (mirrors updateCard for the log view) */
  updateLog(mutate: (log: LogModel) => void): void
  /** clear the kill log and re-seed it from the current card (if any) */
  resetLog(): void
  /** trade the log's team colors (killers red, victims blue, and back) */
  swapLogSides(): void
  /** set/clear a text-color override on whichever model the view shows */
  setColor(key: string, hex: string): void
  clearColor(key: string): void
  /** back to the card as it was opened or last saved */
  resetEdits(): void
  /** step backward / forward in the active card or kill-log edit history */
  undo(): void
  redo(): void
  /** save the displayed card to the online library (its own entry, or a new
   *  one); true on success, false without a login */
  saveCurrent(): Promise<boolean>
  loadSavedCard(id: string): void
  deleteSavedCard(id: string): void
  /** upload a card saved in this browser to the account's own space */
  uploadSavedCard(id: string): Promise<void>
  /** upload a card from an exported .json file as a new online card, into
   *  the space the library shows */
  uploadCardFile(entry: SavedCard): Promise<void>
  /** download an online card as a .json file */
  exportCloudCard(id: string): Promise<void>
  /** run `action` now, or park it behind the unsaved-edits confirm dialog */
  guardEdits(action: () => void): void
  confirmPending(): void
  cancelPending(): void

  /** log in on the server; 'ok' also remembers the login in this browser */
  login(account: string, password: string): Promise<LoginResult>
  /** create an account and log in with it */
  register(input: RegisterInput): Promise<RegisterResult>
  logout(): void
  /** ask the server who is logged in (name and role) */
  refreshAccount(): Promise<void>
  setDisplayName(name: string): Promise<boolean>
  changePassword(oldPassword: string, newPassword: string): Promise<PasswordChangeResult>
  openAuth(mode: 'login' | 'register' | null): void
  openAccount(open: boolean): void

  /** fetch the account's teams (and check the chosen space still exists) */
  refreshTeams(): Promise<void>
  setSpace(space: Space): void
  setSaveSpace(team: number | null): void

  /** fetch the online library list */
  refreshCloud(): Promise<void>
  /** open an online card in the editor (callers guard unsaved edits);
   *  false when it could not be opened (the notice says why) */
  loadCloudCard(id: string): Promise<boolean>
  /** upload the displayed card: update its online entry, or add a new one
   *  when it has none or `asNew` is set; true on success */
  saveCloudCard(asNew?: boolean): Promise<boolean>
  removeCloudCard(id: string): Promise<void>
  /** delete several online cards; the number deleted */
  removeCloudCards(ids: string[]): Promise<number>
  /** replace an online card's content with an imported card file, in place
   *  (its id, space and specializations stay); true on success */
  overwriteCloudCard(id: string, entry: SavedCard): Promise<boolean>
  /** move an online card to a team, or (null) to its maker's own space */
  moveCard(id: string, team: number | null): Promise<boolean>

  /** fetch the specializations */
  refreshSpecs(): Promise<void>
  /** take a specialization row the specializations page just saved (or
   *  added) */
  replaceSpec(row: SpecRow): void
  /** forget a deleted specialization */
  dropSpec(id: number): void
  selectSpec(id: number | null): void
  /** put an online card into exactly these specializations; true on success */
  setCardSpecs(cardId: string, specIds: number[]): Promise<boolean>
  /** setCardSpecs for several cards, the list refreshed once at the end */
  setManyCardSpecs(changes: { cardId: string; specIds: number[] }[]): Promise<boolean>
  togglePendingSpec(specId: number): void
  setSpecDrafts(update: (drafts: Record<number, SpecDraft>) => Record<number, SpecDraft>): void
  setReturnView(view: View | null): void
}

function resolve(db: GameDb, unitId: number, selection: VariantSelection): CardModel {
  return resolveCard(db, unitId, selection)
}

/** whether `card` is still exactly the game unit's own card for `selection`
 *  (nothing renamed, retuned or recolored), so rebuilding it loses nothing */
function isGameCard(db: GameDb, card: CardModel, unitId: number, selection: VariantSelection): boolean {
  const game = upgradeCard(db, resolve(db, unitId, selection))
  return JSON.stringify(game) === JSON.stringify(upgradeCard(db, card))
}

/** a stored card ready for the editor: a copy brought up to the current model */
export function upgradeCard(db: GameDb | null, stored: CardModel): CardModel {
  const card = normalizeCard(structuredClone(stored))
  return db ? fillMissileFlags(db, card) : card
}

const LANG_KEY = 'ba-recard.lang'
/** the free-text nickname the library used before accounts; no longer used */
const OLD_AUTHOR_KEY = 'ba-recard.author'

/** The remembered language, Chinese when none (or storage is unavailable). */
function initialLang(): Lang {
  try {
    localStorage.removeItem(OLD_AUTHOR_KEY)
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'eng' || saved === 'chi') return saved
  } catch {
    // private window / blocked storage: fall through to the default
  }
  return 'chi'
}

function rememberLang(lang: Lang) {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {
    // not fatal: the choice just isn't remembered
  }
}

function errorText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return 'timeout'
  return e instanceof Error ? e.message : String(e)
}

/** the notice for a failed online action; none when the login was turned
 *  down, since the login form replaces the online features then */
function cloudFailure(e: unknown): CloudNotice | null {
  if (e instanceof CloudAuthError) return null
  if (e instanceof CloudConflictError) return { kind: 'error', key: 'cloudConflict' }
  if (e instanceof CloudHttpError && e.reason === 'not_owner') return { kind: 'error', key: 'cloudNotOwner' }
  return { kind: 'error', key: 'cloudFailed', detail: errorText(e) }
}

/** the displayed card in the exported-file format, images compressed */
async function cardPayload(entry: SavedCard): Promise<unknown> {
  return compressCardImages(JSON.parse(serializeSavedCard(entry)) as unknown)
}

/** the list fields of a full row */
function metaOf(row: CloudCardMeta): CloudCardMeta {
  return {
    id: row.id,
    name: row.name,
    author: row.author,
    editor: row.editor ?? '',
    created_by: row.created_by ?? null,
    updated_by: row.updated_by ?? null,
    unit_id: row.unit_id,
    team_id: row.team_id ?? null,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    cost: row.cost,
    icon: row.icon,
    category: row.category,
  }
}

/** the list entry of a card just saved or loaded */
function cardMeta(row: CloudCardMeta, card: CardModel): CloudCardMeta {
  return { ...metaOf(row), cost: card.cost, icon: card.icon ?? null, category: card.category ?? null }
}

const MAX_HISTORY = 50

/** state for a card opened fresh (not an online entry yet) */
function freshCard(card: CardModel, saveSpace: number | null) {
  return {
    card,
    baseline: structuredClone(card),
    dirty: false,
    cardPast: [] as CardModel[],
    cardFuture: [] as CardModel[],
    colorTarget: null,
    cloudLinked: null,
    pendingSpecIds: [],
    cloudNotice: null,
    saveSpace,
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  db: null,
  loadError: null,
  lang: initialLang(),
  selectedUnitId: null,
  selection: {},
  compact: true, // the game opens cards in compact mode
  style: 'new', // the current in-game card style; Legacy is opt-in

  editMode: false,
  // …/#library and …/#specs open straight on those pages
  view: (typeof location !== 'undefined' && viewFromHash(location.hash)) || 'units',
  workView: 'card',
  log: emptyLog(),
  card: null,
  baseline: null,
  dirty: false,
  cardPast: [],
  cardFuture: [],
  logPast: [],
  logFuture: [],
  colorTarget: null,
  pendingAction: null,
  savedCards: loadSavedCards(),
  cloudCards: [],
  cloudListing: false,
  cloudBusy: false,
  cloudNotice: null,
  cloudLinked: null,
  account: currentAccount(),
  authed: isLoggedIn(),
  loginExpired: false,
  weakPassword: false,
  authDialog: null,
  accountDialog: false,
  teams: [],
  space: 'mine',
  saveSpace: null,
  specs: null,
  specsLoading: false,
  specsNotice: null,
  pendingSpecIds: [],
  specBusy: false,
  specDrafts: {},
  specSelected: null,
  returnView: null,
  details: (typeof location !== 'undefined' && detailsFromHash(location.hash)) || null,
  detailsReturn: 'units',

  async load() {
    try {
      const db = await loadGameDb(get().lang)
      set({ db })
    } catch (e) {
      set({ loadError: e instanceof Error ? e.message : String(e) })
    }
  },

  async setLang(lang) {
    if (lang === get().lang) return
    try {
      const db = await loadGameDb(lang)
      rememberLang(lang)
      // The card text follows the language too: re-resolve the displayed
      // card, unless it carries manual edits, which are kept as they are.
      const { selectedUnitId, selection, dirty, card, cloudLinked } = get()
      const relocalize = card && !dirty && !cloudLinked && selectedUnitId != null && db.units.has(selectedUnitId)
      const next = relocalize ? resolve(db, selectedUnitId, selection) : null
      set({
        lang,
        db,
        ...(next
          ? { card: next, baseline: structuredClone(next), cardPast: [], cardFuture: [], colorTarget: null }
          : {}),
      })
    } catch (e) {
      set({ loadError: e instanceof Error ? e.message : String(e) })
    }
  },

  selectUnit(unitId) {
    const { db } = get()
    const saveSpace = spaceTeam(get().space)
    if (!db || unitId == null) {
      set({ selectedUnitId: unitId, selection: {}, ...freshCard(emptyCard(), saveSpace), card: null, baseline: null, returnView: null })
      return
    }
    set({ selectedUnitId: unitId, selection: {}, ...freshCard(resolve(db, unitId, {}), saveSpace), returnView: null })
  },

  selectOption(modificationId, optionId) {
    const { db, selectedUnitId, selection, card } = get()
    if (!db || selectedUnitId == null) return
    // A card changed from the game's own (a library card, an edited copy)
    // would lose its name and edits if rebuilt from game data: the game's
    // slots become its own instead, each option with the game's weapons for
    // it, and the option is picked there (cost and the option's weapons
    // change, the rest stays).
    if (card && !card.mods && !isGameCard(db, card, selectedUnitId, selection)) {
      const slots = gameModSlots(db, selectedUnitId, selection)
      const slot = slots.findIndex((s) => s.key === String(modificationId))
      const option = slots[slot]?.options.findIndex((o) => o.key === String(optionId)) ?? -1
      const { dirty, editMode, cardPast, cardFuture } = get()
      get().updateCard((c) => makeGameSlotsCustom(db, c, selectedUnitId, selection))
      if (slot >= 0 && option >= 0) get().selectCardMod(slot, option)
      // only a look at the variant outside edit mode (see selectCardMod)
      if (!editMode) set({ dirty, cardPast, cardFuture })
      return
    }
    // still the game's card: the variant rebuilds it (asking first when it
    // has unsaved edits, e.g. only its colors changed)
    const next = { ...selection, [modificationId]: optionId }
    get().guardEdits(() => {
      const rebuilt = resolve(db, selectedUnitId, next)
      set({ selection: next, card: rebuilt, dirty: false, cardPast: [], cardFuture: [], colorTarget: null })
      // a game card not yet online starts over from the new variant
      if (!get().cloudLinked) set({ baseline: structuredClone(rebuilt) })
    })
  },

  setCompact(compact) {
    set({ compact })
  },

  setStyle(style) {
    set({ style })
  },

  setEditMode(on) {
    set(on ? { editMode: true } : { editMode: false, colorTarget: null })
  },

  setView(view) {
    if (view === get().view) return
    // Entering an empty log auto-seeds a first entry from the current card and
    // opens edit mode so the user can build immediately.
    if (view === 'log' && get().log.entries.length === 0) {
      const { db, card, selection } = get()
      if (db && card)
        set({ log: { entries: [emptyLogEntry(logUnitFromCard(db, card, selection))] }, editMode: true })
    }
    const work = view === 'card' || view === 'log'
    set({
      view,
      colorTarget: null,
      // notices belong to the page they were shown on
      cloudNotice: null,
      // the back button is for one trip only
      ...(work ? { workView: view } : { returnView: null }),
    })
  },

  openInMaker(unitId, selection, returnTo = 'units') {
    get().guardEdits(() => {
      const { db } = get()
      if (!db || !db.units.has(unitId)) return
      set({
        selectedUnitId: unitId,
        selection,
        ...freshCard(resolve(db, unitId, selection), spaceTeam(get().space)),
      })
      get().setView('card')
      set({ returnView: returnTo })
    })
  },

  openDetails(unitId, selection, returnTo = 'units') {
    set({ details: { unitId, options: Object.values(selection) }, detailsReturn: returnTo })
    get().setView('unit')
  },

  setDetails(ref) {
    set({ details: ref })
  },

  openCloudInMaker(id, returnTo) {
    get().guardEdits(() => {
      void get()
        .loadCloudCard(id)
        .then((ok) => {
          if (!ok) return
          get().setView('card')
          set({ returnView: returnTo ?? null })
        })
    })
  },

  newBlankCard() {
    get().guardEdits(() => {
      set({ selectedUnitId: null, selection: {}, ...freshCard(emptyCard(), spaceTeam(get().space)), editMode: true })
      get().setView('card')
    })
  },

  openCardFile(entry) {
    get().guardEdits(() => {
      const card = upgradeCard(get().db, entry.card)
      set({
        selectedUnitId: entry.card.unitId,
        selection: entry.selection ?? {},
        compact: entry.compact,
        style: entry.style ?? get().style,
        ...freshCard(card, spaceTeam(get().space)),
        // not in the library yet
        dirty: true,
      })
      get().setView('card')
    })
  },

  selectCardMod(slot, option) {
    // outside edit mode picking an option is only a look at that variant:
    // closing the card afterwards asks nothing (edits start with "Edit")
    const { dirty, editMode, cardPast, cardFuture } = get()
    get().updateCard((c) => chooseModOption(c, slot, option))
    if (!editMode) set({ dirty, cardPast, cardFuture })
  },

  setColorTarget(key) {
    set({ colorTarget: key })
  },

  updateCard(mutate) {
    const { card, cardPast } = get()
    if (!card) return
    const copy = structuredClone(card)
    mutate(copy)
    if (JSON.stringify(card) === JSON.stringify(copy)) return
    set({
      card: copy,
      dirty: true,
      cardPast: [...cardPast.slice(-(MAX_HISTORY - 1)), structuredClone(card)],
      cardFuture: [],
    })
  },

  updateLog(mutate) {
    const { log, logPast } = get()
    const copy = structuredClone(log)
    mutate(copy)
    if (JSON.stringify(log) === JSON.stringify(copy)) return
    set({
      log: copy,
      logPast: [...logPast.slice(-(MAX_HISTORY - 1)), structuredClone(log)],
      logFuture: [],
    })
  },

  resetLog() {
    const { db, card, log, logPast, selection } = get()
    const entries = db && card ? [emptyLogEntry(logUnitFromCard(db, card, selection))] : []
    const next = { entries, swapped: log.swapped }
    // which side is "yours" is a standing preference, not log content — keep it
    set({
      log: next,
      logPast: [...logPast.slice(-(MAX_HISTORY - 1)), structuredClone(log)],
      logFuture: [],
      colorTarget: null,
    })
  },

  swapLogSides() {
    get().updateLog((l) => void (l.swapped = !l.swapped))
  },

  setColor(key, hex) {
    if (get().view === 'log') get().updateLog((l) => void ((l.textColors ??= {})[key] = hex))
    else get().updateCard((c) => void ((c.textColors ??= {})[key] = hex))
  },

  clearColor(key) {
    if (get().view === 'log')
      get().updateLog((l) => void (l.textColors && delete l.textColors[key]))
    else get().updateCard((c) => void (c.textColors && delete c.textColors[key]))
  },

  resetEdits() {
    const { card, baseline, cardPast } = get()
    if (!baseline) return
    const nextPast =
      card && JSON.stringify(card) !== JSON.stringify(baseline)
        ? [...cardPast.slice(-(MAX_HISTORY - 1)), structuredClone(card)]
        : cardPast
    set({
      card: structuredClone(baseline),
      dirty: false,
      cardPast: nextPast,
      cardFuture: [],
      colorTarget: null,
    })
  },

  undo() {
    if (get().view === 'log') {
      const { log, logPast, logFuture } = get()
      if (logPast.length === 0) return
      const prev = logPast[logPast.length - 1]!
      set({
        log: structuredClone(prev),
        logPast: logPast.slice(0, -1),
        logFuture: [...logFuture.slice(-(MAX_HISTORY - 1)), structuredClone(log)],
        colorTarget: null,
      })
      return
    }
    const { card, baseline, cardPast, cardFuture } = get()
    if (!card || cardPast.length === 0) return
    const prev = cardPast[cardPast.length - 1]!
    const dirty = !baseline || JSON.stringify(prev) !== JSON.stringify(baseline)
    set({
      card: structuredClone(prev),
      dirty,
      cardPast: cardPast.slice(0, -1),
      cardFuture: [...cardFuture.slice(-(MAX_HISTORY - 1)), structuredClone(card)],
      colorTarget: null,
    })
  },

  redo() {
    if (get().view === 'log') {
      const { log, logPast, logFuture } = get()
      if (logFuture.length === 0) return
      const next = logFuture[logFuture.length - 1]!
      set({
        log: structuredClone(next),
        logPast: [...logPast.slice(-(MAX_HISTORY - 1)), structuredClone(log)],
        logFuture: logFuture.slice(0, -1),
        colorTarget: null,
      })
      return
    }
    const { card, baseline, cardPast, cardFuture } = get()
    if (!card || cardFuture.length === 0) return
    const next = cardFuture[cardFuture.length - 1]!
    const dirty = !baseline || JSON.stringify(next) !== JSON.stringify(baseline)
    set({
      card: structuredClone(next),
      dirty,
      cardPast: [...cardPast.slice(-(MAX_HISTORY - 1)), structuredClone(card)],
      cardFuture: cardFuture.slice(0, -1),
      colorTarget: null,
    })
  },

  async saveCurrent() {
    // cards live in the online library; without a login there is nowhere
    // to save (the dialog offers a JSON export instead)
    if (!get().authed) return false
    return get().saveCloudCard(false)
  },

  loadSavedCard(id) {
    const entry = get().savedCards.find((s) => s.id === id)
    if (!entry) return
    set({
      selectedUnitId: entry.card.unitId,
      selection: entry.selection ?? {},
      compact: entry.compact,
      style: entry.style ?? get().style,
      ...freshCard(upgradeCard(get().db, entry.card), null),
    })
  },

  deleteSavedCard(id) {
    const next = get().savedCards.filter((s) => s.id !== id)
    persistSavedCards(next)
    set({ savedCards: next })
  },

  async uploadSavedCard(id) {
    const entry = get().savedCards.find((s) => s.id === id)
    if (!entry) return
    set({ cloudBusy: true, cloudNotice: null })
    try {
      const row = await createCloudCard(
        { name: entry.name, unit_id: entry.card.unitId, data: await cardPayload(entry) },
        null,
      )
      // remembered, so "upload all" skips it and the list marks it
      const next = get().savedCards.map((s) => (s.id === id ? { ...s, uploadedId: row.id } : s))
      persistSavedCards(next)
      set((s) => ({
        savedCards: next,
        cloudNotice: { kind: 'ok', key: 'cloudCreated' },
        cloudCards: [cardMeta(row, entry.card), ...s.cloudCards],
      }))
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
    } finally {
      set({ cloudBusy: false })
    }
  },

  async uploadCardFile(entry) {
    set({ cloudBusy: true, cloudNotice: null })
    try {
      const row = await createCloudCard(
        { name: entry.name, unit_id: entry.card.unitId, data: await cardPayload(entry) },
        spaceTeam(get().space),
      )
      set((s) => ({
        cloudNotice: { kind: 'ok', key: 'cloudCreated' },
        cloudCards: [cardMeta(row, entry.card), ...s.cloudCards],
      }))
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
    } finally {
      set({ cloudBusy: false })
    }
  },

  async exportCloudCard(id) {
    set({ cloudNotice: null })
    try {
      const row = await getCloudCard(id)
      const entry = row ? parseSavedCardFile(JSON.stringify(row.data)) : null
      if (!entry) {
        set({ cloudNotice: { kind: 'error', key: 'cloudMissing' } })
        return
      }
      exportSavedCardJson(entry)
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
    }
  },

  guardEdits(action) {
    if (get().dirty) set({ pendingAction: action })
    else action()
  },

  confirmPending() {
    const action = get().pendingAction
    set({ pendingAction: null })
    action?.()
  },

  cancelPending() {
    set({ pendingAction: null })
  },

  async login(account, password) {
    const result = await serverLogin(account, password)
    if (result === 'ok') {
      set({
        account: currentAccount(),
        authed: true,
        loginExpired: false,
        weakPassword: password.length < 6,
        authDialog: null,
      })
      void get().refreshTeams()
      void get().refreshCloud()
      void get().refreshSpecs()
    }
    return result
  },

  async register(input) {
    const result = await serverRegister(input)
    if (result === 'ok') {
      set({ account: currentAccount(), authed: true, loginExpired: false, weakPassword: false, authDialog: null })
      void get().refreshTeams()
      void get().refreshCloud()
      void get().refreshSpecs()
    }
    return result
  },

  logout() {
    forgetLogin()
    set({
      account: null,
      authed: false,
      loginExpired: false,
      weakPassword: false,
      accountDialog: false,
      cloudCards: [],
      cloudLinked: null,
      cloudNotice: null,
      teams: [],
      space: 'mine',
      saveSpace: null,
      specs: null,
      specsNotice: null,
      specDrafts: {},
      specSelected: null,
      pendingSpecIds: [],
      ...(get().view === 'admin' ? { view: 'units' as View } : {}),
    })
  },

  async refreshAccount() {
    if (!get().authed) return
    try {
      const account = await fetchMe()
      if (!account) {
        // the account behind this login no longer exists
        get().logout()
        return
      }
      rememberAccount(account)
      set({ account })
    } catch {
      // offline or refused: keep what is known; a turned-down login is
      // handled by onLoginExpired
    }
  },

  async setDisplayName(name) {
    try {
      const account = await saveDisplayName(name)
      if (!account) return false
      rememberAccount(account)
      set({ account })
      return true
    } catch {
      return false
    }
  },

  changePassword(oldPassword, newPassword) {
    return serverChangePassword(oldPassword, newPassword).then((result) => {
      if (result === 'ok') set({ weakPassword: false })
      return result
    })
  },

  openAuth(mode) {
    set({ authDialog: mode })
  },

  openAccount(open) {
    set({ accountDialog: open })
  },

  async refreshTeams() {
    if (!get().authed) return
    try {
      const teams = await myTeams()
      const { account, space } = get()
      const name = account?.username ?? ''
      // the space chosen before, else the first team (the old shared
      // library for accounts from before teams), else the account's own
      const chosen =
        validSpace(space, account, teams) === space && space !== 'mine'
          ? space
          : (validSpace(rememberedSpace(name), account, teams) ?? memberTeams(teams)[0]?.id ?? 'mine')
      const saveSpace = get().saveSpace
      set({
        teams,
        space: chosen,
        saveSpace: saveSpace != null && memberTeams(teams).some((t) => t.id === saveSpace) ? saveSpace : spaceTeam(chosen),
      })
    } catch {
      // offline: keep what is known
    }
  },

  setSpace(space) {
    const name = get().account?.username
    if (name) rememberSpace(name, space)
    // a card not yet in the library goes where the pages look
    set({ space, ...(get().cloudLinked ? {} : { saveSpace: spaceTeam(space) }) })
  },

  setSaveSpace(team) {
    set({ saveSpace: team })
  },

  async refreshCloud() {
    if (!get().authed) return
    set({ cloudListing: true })
    try {
      set({ cloudCards: await listCloudCards() })
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
    } finally {
      set({ cloudListing: false })
    }
  },

  async loadCloudCard(id) {
    set({ cloudBusy: true, cloudNotice: null })
    try {
      const row = await getCloudCard(id)
      const entry = row ? parseSavedCardFile(JSON.stringify(row.data)) : null
      if (!row || !entry) {
        set({ cloudNotice: { kind: 'error', key: 'cloudMissing' } })
        void get().refreshCloud()
        return false
      }
      const card = upgradeCard(get().db, entry.card)
      set({
        selectedUnitId: entry.card.unitId,
        selection: entry.selection ?? {},
        compact: entry.compact,
        style: entry.style ?? get().style,
        card,
        baseline: structuredClone(card),
        dirty: false,
        cardPast: [],
        cardFuture: [],
        colorTarget: null,
        cloudLinked: { id: row.id, version: row.version },
        pendingSpecIds: [],
        saveSpace: row.team_id ?? null,
      })
      // keep the list entry current (someone may have saved it meanwhile)
      const meta = cardMeta(row, entry.card)
      set((s) => ({
        cloudCards: s.cloudCards.some((c) => c.id === row.id)
          ? s.cloudCards.map((c) => (c.id === row.id ? { ...c, ...meta } : c))
          : [meta, ...s.cloudCards],
      }))
      return true
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
      return false
    } finally {
      set({ cloudBusy: false })
    }
  },

  async saveCloudCard(asNew = false) {
    const { card, compact, style, selection, cloudLinked, pendingSpecIds, saveSpace, cloudCards } = get()
    if (!card) return false
    set({ cloudBusy: true, cloudNotice: null })
    try {
      const name = card.name.trim() || 'Untitled'
      // same JSON as an exported card file, so entries load like imports
      const data = await cardPayload({ id: '', name, savedAt: Date.now(), compact, style, selection, card })
      const input = { name, unit_id: card.unitId, data }
      const updating = !!cloudLinked && !asNew
      // a copy of an online card stays in that card's space
      const team = cloudLinked ? (cloudCards.find((c) => c.id === cloudLinked.id)?.team_id ?? null) : saveSpace
      const row = updating
        ? await updateCloudCard(cloudLinked.id, cloudLinked.version, input)
        : await createCloudCard(input, team)
      set((s) => ({
        cloudLinked: { id: row.id, version: row.version },
        baseline: structuredClone(card),
        dirty: false,
        cloudNotice: { kind: 'ok', key: updating ? 'cloudUpdated' : 'cloudCreated' },
        cloudCards: [cardMeta(row, card), ...s.cloudCards.filter((c) => c.id !== row.id)],
        pendingSpecIds: [],
        saveSpace: row.team_id ?? null,
      }))
      // a card uploaded for the first time joins the specializations picked for it
      if (!cloudLinked && pendingSpecIds.length > 0) await get().setCardSpecs(row.id, pendingSpecIds)
      return true
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
      return false
    } finally {
      set({ cloudBusy: false })
    }
  },

  async removeCloudCard(id) {
    set({ cloudBusy: true, cloudNotice: null })
    try {
      await deleteCloudCard(id)
      set((s) => ({
        cloudCards: s.cloudCards.filter((c) => c.id !== id),
        cloudLinked: s.cloudLinked?.id === id ? null : s.cloudLinked,
        cloudNotice: { kind: 'ok', key: 'cloudDeleted' },
      }))
      // the server also took it out of its specializations
      void get().refreshSpecs()
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
    } finally {
      set({ cloudBusy: false })
    }
  },

  async removeCloudCards(ids) {
    set({ cloudBusy: true, cloudNotice: null })
    const gone: string[] = []
    try {
      for (const id of ids) {
        await deleteCloudCard(id)
        gone.push(id)
      }
      set({ cloudNotice: { kind: 'ok', key: 'cloudDeleted' } })
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
    } finally {
      set((s) => ({
        cloudBusy: false,
        cloudCards: s.cloudCards.filter((c) => !gone.includes(c.id)),
        cloudLinked: s.cloudLinked && gone.includes(s.cloudLinked.id) ? null : s.cloudLinked,
      }))
      // the server also took them out of their specializations
      if (gone.length > 0) void get().refreshSpecs()
    }
    return gone.length
  },

  async overwriteCloudCard(id, entry) {
    const meta = get().cloudCards.find((c) => c.id === id)
    if (!meta) return false
    set({ cloudBusy: true, cloudNotice: null })
    try {
      const row = await updateCloudCard(id, meta.version, {
        name: entry.name,
        unit_id: entry.card.unitId,
        data: await cardPayload(entry),
      })
      set((s) => ({
        cloudNotice: { kind: 'ok', key: 'cloudUpdated' },
        // (a copy open in the card maker keeps its old version, so saving it
        // there reports the conflict instead of undoing the import)
        cloudCards: [cardMeta({ ...meta, ...row }, entry.card), ...s.cloudCards.filter((c) => c.id !== id)],
      }))
      return true
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
      return false
    } finally {
      set({ cloudBusy: false })
    }
  },

  async moveCard(id, team) {
    const meta = get().cloudCards.find((c) => c.id === id)
    if (!meta) return false
    set({ cloudBusy: true, cloudNotice: null })
    try {
      const row = await moveCloudCard(id, meta.version, team)
      set((s) => ({
        cloudCards: s.cloudCards.map((c) => (c.id === id ? { ...c, ...metaOf({ ...c, ...row }) } : c)),
        cloudLinked: s.cloudLinked?.id === id ? { id, version: row.version } : s.cloudLinked,
        saveSpace: s.cloudLinked?.id === id ? (row.team_id ?? null) : s.saveSpace,
      }))
      return true
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
      return false
    } finally {
      set({ cloudBusy: false })
    }
  },

  async refreshSpecs() {
    if (!get().authed) return
    set({ specsLoading: true })
    try {
      set({ specs: await listSpecs(), specsNotice: null })
    } catch (e) {
      if (e instanceof CloudAuthError) return
      set({
        specsNotice:
          e instanceof CloudMissingTableError
            ? { kind: 'error', key: 'specsMissing' }
            : { kind: 'error', key: 'cloudFailed', detail: errorText(e) },
      })
    } finally {
      set({ specsLoading: false })
    }
  },

  replaceSpec(row) {
    set((s) => ({
      specs: s.specs?.some((r) => r.id === row.id)
        ? s.specs.map((r) => (r.id === row.id ? row : r))
        : [...(s.specs ?? []), row],
    }))
  },

  dropSpec(id) {
    set((s) => {
      const { [id]: _, ...drafts } = s.specDrafts
      return {
        specs: s.specs?.filter((r) => r.id !== id) ?? null,
        specDrafts: drafts,
        specSelected: s.specSelected === id ? null : s.specSelected,
      }
    })
  },

  selectSpec(id) {
    set({ specSelected: id })
  },

  async setCardSpecs(cardId, specIds) {
    set({ specBusy: true })
    try {
      await serverSetCardSpecs(cardId, specIds)
      await get().refreshSpecs()
      return true
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
      return false
    } finally {
      set({ specBusy: false })
    }
  },

  async setManyCardSpecs(changes) {
    set({ specBusy: true })
    try {
      for (const c of changes) await serverSetCardSpecs(c.cardId, c.specIds)
      return true
    } catch (e) {
      set({ cloudNotice: cloudFailure(e) })
      return false
    } finally {
      await get().refreshSpecs()
      set({ specBusy: false })
    }
  },

  setSpecDrafts(update) {
    set((s) => ({ specDrafts: update(s.specDrafts) }))
  },

  setReturnView(view) {
    set({ returnView: view })
  },

  togglePendingSpec(specId) {
    set((s) => ({
      pendingSpecIds: s.pendingSpecIds.includes(specId)
        ? s.pendingSpecIds.filter((id) => id !== specId)
        : [...s.pendingSpecIds, specId].sort((a, b) => a - b),
    }))
  },
}))

// The server turned the remembered login down (expired, the password was
// changed elsewhere, the account was deleted): show the login form again.
// The card being edited, and which online card it came from, stay, so it can
// still be saved after logging in.
onLoginExpired(() =>
  useAppStore.setState({
    account: null,
    authed: false,
    loginExpired: true,
    cloudCards: [],
    cloudNotice: null,
    teams: [],
    specs: null,
  }),
)
