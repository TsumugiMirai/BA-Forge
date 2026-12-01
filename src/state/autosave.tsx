// Keeps unsaved work in this browser while it is being edited (state/drafts)
// and offers it back when the page opens again: the card in the card maker
// while it has unsaved edits, and unsaved specialization edits.

import type { CardModel, CardStyle } from '../card/model'
import type { VariantSelection } from '../data/resolve'
import type { SpecDraft } from './store'
import { upgradeCard, useAppStore } from './store'
import { clearDraft, loadDraft, saveDraft } from './drafts'
import { openDialog } from '../ui/dialogs'
import { t } from '../ui/i18n'

interface MakerDraft {
  v: 1
  /** account that was logged in (null: none) */
  user: string | null
  savedAt: number
  card: CardModel
  baseline: CardModel | null
  selectedUnitId: number | null
  selection: VariantSelection
  compact: boolean
  style: CardStyle
  cloudLinked: { id: string; version: number } | null
  pendingSpecIds: number[]
  saveSpace: number | null
}

interface SpecsDraft {
  v: 1
  user: string | null
  savedAt: number
  drafts: Record<number, SpecDraft>
}

/** drafts older than this are not offered back */
const MAX_AGE_MS = 30 * 24 * 3600 * 1000
const DELAY_MS = 700

let started = false
/** lets the autosave start writing once the old drafts were offered */
let readyHook: (() => void) | null = null

/** Write drafts as the work changes (a moment after the last change). */
export function startAutosave(): void {
  if (started) return
  started = true
  let makerTimer: ReturnType<typeof setTimeout> | undefined
  let specsTimer: ReturnType<typeof setTimeout> | undefined
  // nothing is written until the drafts found at start-up were offered
  let ready = false
  readyHook = () => (ready = true)

  useAppStore.subscribe((s, prev) => {
    if (!ready) return
    const user = s.account?.username ?? null
    if (s.card !== prev.card || s.dirty !== prev.dirty || s.cloudLinked !== prev.cloudLinked) {
      clearTimeout(makerTimer)
      if (!s.dirty || !s.card) void clearDraft('maker')
      else
        makerTimer = setTimeout(() => {
          const now = useAppStore.getState()
          if (!now.dirty || !now.card) return
          const draft: MakerDraft = {
            v: 1,
            user,
            savedAt: Date.now(),
            card: now.card,
            baseline: now.baseline,
            selectedUnitId: now.selectedUnitId,
            selection: now.selection,
            compact: now.compact,
            style: now.style,
            cloudLinked: now.cloudLinked,
            pendingSpecIds: now.pendingSpecIds,
            saveSpace: now.saveSpace,
          }
          void saveDraft('maker', draft)
        }, DELAY_MS)
    }
    if (s.specDrafts !== prev.specDrafts) {
      clearTimeout(specsTimer)
      if (Object.keys(s.specDrafts).length === 0) void clearDraft('specs')
      else
        specsTimer = setTimeout(() => {
          const drafts = useAppStore.getState().specDrafts
          if (Object.keys(drafts).length === 0) return
          const draft: SpecsDraft = { v: 1, user, savedAt: Date.now(), drafts }
          void saveDraft('specs', draft)
        }, DELAY_MS)
    }
  })
}

/** whether there is unsaved work a closing page would lose */
export function hasUnsavedWork(): boolean {
  const s = useAppStore.getState()
  return (s.dirty && !!s.card) || Object.keys(s.specDrafts).length > 0
}

/** Offer back the drafts left by a page that was closed with unsaved work
 *  (once, after the game data has loaded). */
let offered = false

export async function offerDrafts(): Promise<void> {
  if (offered) return
  offered = true
  try {
    const [maker, specs] = await Promise.all([loadDraft<MakerDraft>('maker'), loadDraft<SpecsDraft>('specs')])
    const s = useAppStore.getState()
    const user = s.account?.username ?? null
    const usable = (d: { v?: number; user: string | null; savedAt: number } | null) =>
      !!d && d.v === 1 && Date.now() - d.savedAt < MAX_AGE_MS && (d.user == null || d.user === user)
    const card = usable(maker) ? maker : null
    const specDrafts = usable(specs) && specs && Object.keys(specs.drafts).length > 0 ? specs : null
    if (!card && !specDrafts) return

    const { lang } = s
    const lines: string[] = []
    if (card) lines.push(t(lang, 'draftCard').replace('{name}', card.card.name || '—').replace('{time}', new Date(card.savedAt).toLocaleString()))
    if (specDrafts) lines.push(t(lang, 'draftSpecs').replace('{count}', String(Object.keys(specDrafts.drafts).length)))
    const answer = await openDialog({
      title: t(lang, 'draftTitle'),
      body: (
        <>
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </>
      ),
      choices: [
        { key: 'drop', label: t(lang, 'draftDiscard'), kind: 'danger' },
        { key: 'restore', label: t(lang, 'draftRestore'), kind: 'primary' },
      ],
    })
    if (answer.key !== 'restore') {
      if (answer.key === 'drop') {
        await clearDraft('maker')
        await clearDraft('specs')
      }
      return
    }
    if (card) {
      const db = useAppStore.getState().db
      useAppStore.setState({
        selectedUnitId: card.selectedUnitId,
        selection: card.selection ?? {},
        compact: card.compact,
        style: card.style,
        card: upgradeCard(db, card.card),
        baseline: card.baseline ? upgradeCard(db, card.baseline) : null,
        dirty: true,
        cardPast: [],
        cardFuture: [],
        colorTarget: null,
        cloudLinked: card.cloudLinked,
        pendingSpecIds: card.pendingSpecIds ?? [],
        saveSpace: card.saveSpace ?? null,
      })
      useAppStore.getState().setView('card')
    }
    if (specDrafts) useAppStore.setState({ specDrafts: specDrafts.drafts })
  } finally {
    readyHook?.()
  }
}
