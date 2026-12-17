import { lazy, Suspense, useEffect, useState } from 'react'
import type { View } from './state/store'
import { detailsFromHash, detailsHash, useAppStore, viewFromHash } from './state/store'
import { hasUnsavedWork, offerDrafts, startAutosave } from './state/autosave'
import { AppHeader } from './ui/AppHeader'
import { ArmoryPage } from './armory/ArmoryPage'
import { exportSavedCardJson } from './export/exportJson'
import { AuthDialog } from './auth/AuthForm'
import { AccountDialog } from './auth/AccountDialog'
import { DialogHost } from './ui/dialogs'
import { ToastHost, showToast } from './ui/ToastHost'
import { captureSharedDeck } from './decks/deckStore'
import { ringsOnlyWhileTabbing } from './ui/focusRing'
import { t } from './ui/i18n'
import './app.css'

ringsOnlyWhileTabbing()

// a shared battlegroup's link: read before the address follows the page
captureSharedDeck()

// the pages besides the arsenal load when first opened
const CardMaker = lazy(() => import('./maker/CardMaker').then((m) => ({ default: m.CardMaker })))
const LibraryPage = lazy(() => import('./library/LibraryPage').then((m) => ({ default: m.LibraryPage })))
const SpecsPage = lazy(() => import('./specs/SpecsPage').then((m) => ({ default: m.SpecsPage })))
const DecksPage = lazy(() => import('./decks/DecksPage').then((m) => ({ default: m.DecksPage })))
const AdminPage = lazy(() => import('./admin/AdminPage').then((m) => ({ default: m.AdminPage })))
const UnitDetailsPage = lazy(() => import('./details/UnitDetailsPage').then((m) => ({ default: m.UnitDetailsPage })))
const TierPage = lazy(() => import('./tier/TierPage').then((m) => ({ default: m.TierPage })))

/** the address of each page (the arsenal, the first page, has none) */
const VIEW_HASH: Partial<Record<View, string>> = {
  card: '#maker',
  log: '#maker',
  library: '#library',
  specs: '#specs',
  decks: '#decks',
  admin: '#admin',
  tier: '#tier',
}

export default function App() {
  const db = useAppStore((s) => s.db)
  const loadError = useAppStore((s) => s.loadError)
  const lang = useAppStore((s) => s.lang)
  const view = useAppStore((s) => s.view)
  const details = useAppStore((s) => s.details)
  const pendingAction = useAppStore((s) => s.pendingAction)
  const cloudNotice = useAppStore((s) => s.cloudNotice)
  const load = useAppStore((s) => s.load)
  const setView = useAppStore((s) => s.setView)

  useEffect(() => {
    if (!cloudNotice) return
    const text = cloudNotice.detail
      ? `${t(lang, cloudNotice.key)}: ${cloudNotice.detail}`
      : t(lang, cloudNotice.key)
    showToast(text, cloudNotice.kind)
  }, [cloudNotice, lang])

  useEffect(() => {
    void load()
  }, [load])

  // a login remembered in this browser: who it is, its teams, the online list
  useEffect(() => {
    const s = useAppStore.getState()
    if (!s.authed) return
    void s.refreshAccount()
    void s.refreshTeams()
    void s.refreshCloud()
  }, [])

  // unsaved work is kept as a draft while it is edited; once the game data
  // is in, drafts a closed page left behind are offered back
  useEffect(() => {
    if (!db) return
    startAutosave()
    void offerDrafts()
  }, [db])

  // closing or reloading the page with unsaved work asks first
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedWork()) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  // Pages have their own addresses (…/BA-Forge/#maker, #library, #specs):
  // the store opens the one the page loads with; here the address follows
  // the page, and back/forward switch pages.
  useEffect(() => {
    const fromAddress = () => {
      captureSharedDeck()
      const page = viewFromHash(location.hash)
      const ref = detailsFromHash(location.hash)
      if (ref) useAppStore.getState().setDetails(ref)
      if (page === 'card') setView(useAppStore.getState().workView)
      else if (page) setView(page)
    }
    window.addEventListener('hashchange', fromAddress)
    window.addEventListener('popstate', fromAddress)
    return () => {
      window.removeEventListener('hashchange', fromAddress)
      window.removeEventListener('popstate', fromAddress)
    }
  }, [setView])
  useEffect(() => {
    const want = view === 'unit' && details ? detailsHash(details) : (VIEW_HASH[view] ?? '')
    if (location.hash === want) return
    // another option on the details page replaces its address
    if (view === 'unit' && detailsFromHash(location.hash))
      history.replaceState(null, '', location.pathname + location.search + want)
    else if (want) location.hash = want
    else history.pushState(null, '', location.pathname + location.search)
  }, [view, details])

  if (loadError) return <div className="app-error">{t(lang, 'loadFailed')}: {loadError}</div>
  if (!db) return <div className="app-loading">{t(lang, 'loading')}</div>

  return (
    <div className="app">
      <AppHeader />
      <Suspense fallback={<div className="page app-loading-page">{t(lang, 'cloudLoading')}</div>}>
        {view === 'units' ? (
          <main className="page">
            <ArmoryPage />
          </main>
        ) : view === 'library' ? (
          <main className="page page-full">
            <LibraryPage />
          </main>
        ) : view === 'specs' ? (
          <main className="page page-full">
            <SpecsPage />
          </main>
        ) : view === 'decks' ? (
          <main className="page">
            <DecksPage />
          </main>
        ) : view === 'admin' ? (
          <main className="page page-full">
            <AdminPage />
          </main>
        ) : view === 'unit' ? (
          <main className="page page-full">
            <UnitDetailsPage />
          </main>
        ) : view === 'tier' ? (
          <main className="page">
            <TierPage />
          </main>
        ) : (
          <CardMaker />
        )}
      </Suspense>
      {pendingAction && <UnsavedDialog />}
      <AuthDialog />
      <AccountDialog />
      <DialogHost />
      <ToastHost />
    </div>
  )
}

/** "Unsaved edits": shown before something replaces an edited card. Saving
 *  goes to the online library (its own entry, else a new one); without a
 *  login the card can be exported as JSON instead. */
function UnsavedDialog() {
  const lang = useAppStore((s) => s.lang)
  const confirmPending = useAppStore((s) => s.confirmPending)
  const cancelPending = useAppStore((s) => s.cancelPending)
  const saveCurrent = useAppStore((s) => s.saveCurrent)
  const authed = useAppStore((s) => s.authed)
  const card = useAppStore((s) => s.card)
  const compact = useAppStore((s) => s.compact)
  const style = useAppStore((s) => s.style)
  const selection = useAppStore((s) => s.selection)
  const cloudBusy = useAppStore((s) => s.cloudBusy)
  const notice = useAppStore((s) => s.cloudNotice)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelPending()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancelPending])

  return (
    <div className="crop-overlay" onMouseDown={(e) => e.target === e.currentTarget && cancelPending()}>
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-label={t(lang, 'unsavedTitle')}>
        <h3>{t(lang, 'unsavedTitle')}</h3>
        <p>{t(lang, 'unsavedBody')}</p>
        {failed && notice?.kind === 'error' && (
          <div className="saved-error">
            {t(lang, notice.key)}
            {notice.detail ? `: ${notice.detail}` : ''}
          </div>
        )}
        <div className="confirm-actions">
          <button onClick={cancelPending}>{t(lang, 'cancel')}</button>
          {authed ? (
            <button
              disabled={cloudBusy}
              onClick={async () => {
                if (await saveCurrent()) confirmPending()
                else setFailed(true)
              }}
            >
              {cloudBusy ? t(lang, 'cloudWorking') : t(lang, 'saveAndSwitch')}
            </button>
          ) : (
            card && (
              <button
                onClick={() => {
                  exportSavedCardJson({ id: '', name: card.name.trim() || 'Untitled', savedAt: Date.now(), compact, style, selection, card })
                  confirmPending()
                }}
              >
                {t(lang, 'exportAndSwitch')}
              </button>
            )
          )}
          <button className="danger" onClick={confirmPending}>
            {t(lang, 'discard')}
          </button>
        </div>
      </div>
    </div>
  )
}
