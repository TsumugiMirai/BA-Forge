import { useEffect, useState } from 'react'
import { useAppStore } from '../state/store'
import { removeTeamMember } from '../cloud/account'
import { isAdmin } from './auth'
import type { UiStringKey } from '../ui/i18n'
import { t } from '../ui/i18n'
import { confirmDialog } from '../ui/dialogs'
import './auth.css'

type Notice = { kind: 'ok' | 'error'; key: UiStringKey; detail?: string } | null

const ROLE_KEY: Record<'superadmin' | 'admin' | 'member', UiStringKey> = {
  superadmin: 'roleSuper',
  admin: 'roleAdmin',
  member: 'roleMember',
}

function NoticeLine({ notice }: { notice: Notice }) {
  const lang = useAppStore((s) => s.lang)
  if (!notice) return null
  return (
    <div className={notice.kind === 'error' ? 'saved-error' : 'cloud-ok'}>
      {t(lang, notice.key)}
      {notice.detail ? `: ${notice.detail}` : ''}
    </div>
  )
}

/** Account settings: display name, password, the account's teams, and for
 *  admins the way to the account management page. */
export function AccountDialog() {
  const open = useAppStore((s) => s.accountDialog)
  const openAccount = useAppStore((s) => s.openAccount)
  const account = useAppStore((s) => s.account)
  const lang = useAppStore((s) => s.lang)

  useEffect(() => {
    if (!open || !account) return
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.dialog-overlay')) return
      if (e.key === 'Escape') openAccount(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, account, openAccount])

  if (!open || !account) return null
  return (
    <div className="crop-overlay" onMouseDown={(e) => e.target === e.currentTarget && openAccount(false)}>
      <div className="auth-dialog account-dialog" role="dialog" aria-modal="true" aria-label={t(lang, 'accountSettings')}>
        <button className="picker-dialog-close auth-close" aria-label="close" onClick={() => openAccount(false)}>
          ×
        </button>
        <AccountSettings />
        <TeamsSection />
      </div>
    </div>
  )
}

function AccountSettings() {
  const lang = useAppStore((s) => s.lang)
  const account = useAppStore((s) => s.account)!
  const weakPassword = useAppStore((s) => s.weakPassword)
  const setDisplayName = useAppStore((s) => s.setDisplayName)
  const changePassword = useAppStore((s) => s.changePassword)
  const logout = useAppStore((s) => s.logout)
  const openAccount = useAppStore((s) => s.openAccount)
  const setView = useAppStore((s) => s.setView)
  const [name, setName] = useState(account.displayName)
  const [nameNotice, setNameNotice] = useState<Notice>(null)
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [pwNotice, setPwNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)

  async function saveName() {
    setBusy(true)
    const ok = await setDisplayName(name)
    setBusy(false)
    setNameNotice(ok ? { kind: 'ok', key: 'displayNameSaved' } : { kind: 'error', key: 'actionFailed' })
  }

  async function savePassword() {
    if (newPw.length < 6) return setPwNotice({ kind: 'error', key: 'registerPassword' })
    if (newPw !== newPw2) return setPwNotice({ kind: 'error', key: 'registerMismatch' })
    setBusy(true)
    const result = await changePassword(oldPw, newPw)
    setBusy(false)
    if (result === 'ok') {
      setOldPw('')
      setNewPw('')
      setNewPw2('')
    }
    setPwNotice(
      result === 'ok'
        ? { kind: 'ok', key: 'passwordChanged' }
        : result === 'wrong'
          ? { kind: 'error', key: 'passwordWrong' }
          : result === 'password'
            ? { kind: 'error', key: 'registerPassword' }
            : { kind: 'error', key: 'actionFailed' },
    )
  }

  return (
    <>
      <div className="account-head">
        <span className="account-avatar large">{(account.displayName || account.username).slice(0, 1)}</span>
        <div className="account-head-text">
          <h3>{account.displayName || account.username}</h3>
          <div className="auth-hint">
            {t(lang, 'account')}: {account.username} ·{' '}
            <span className={`role-badge ${account.role}`}>{t(lang, ROLE_KEY[account.role])}</span>
          </div>
        </div>
        <button className="account-logout" onClick={logout}>
          {t(lang, 'logout')}
        </button>
      </div>

      {isAdmin(account) && (
        <button
          className="auth-small account-admin-link"
          onClick={() => {
            openAccount(false)
            setView('admin')
          }}
        >
          {t(lang, 'adminPage')} →
        </button>
      )}

      <section className="account-section">
        <h4>{t(lang, 'displayName')}</h4>
        <div className="account-row">
          <input
            className="cloud-input"
            value={name}
            maxLength={32}
            placeholder={account.username}
            onChange={(e) => {
              setName(e.target.value)
              setNameNotice(null)
            }}
          />
          <button className="auth-small" disabled={busy || name.trim() === account.displayName} onClick={() => void saveName()}>
            {t(lang, 'saveDisplayName')}
          </button>
        </div>
        <NoticeLine notice={nameNotice} />
      </section>

      <section className="account-section">
        <h4>{t(lang, 'changePasswordTitle')}</h4>
        {weakPassword && <div className="account-warning">{t(lang, 'weakPasswordHint')}</div>}
        <form
          className="account-password"
          onSubmit={(e) => {
            e.preventDefault()
            void savePassword()
          }}
        >
          <input type="text" autoComplete="username" value={account.username} readOnly hidden />
          <input
            className="cloud-input"
            type="password"
            autoComplete="current-password"
            placeholder={t(lang, 'oldPassword')}
            value={oldPw}
            onChange={(e) => setOldPw(e.target.value)}
          />
          <input
            className="cloud-input"
            type="password"
            autoComplete="new-password"
            placeholder={t(lang, 'newPassword')}
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
          />
          <input
            className="cloud-input"
            type="password"
            autoComplete="new-password"
            placeholder={t(lang, 'passwordRepeat')}
            value={newPw2}
            onChange={(e) => setNewPw2(e.target.value)}
          />
          <button className="auth-small" type="submit" disabled={busy || !oldPw || !newPw}>
            {t(lang, 'changePasswordButton')}
          </button>
        </form>
        <NoticeLine notice={pwNotice} />
      </section>
    </>
  )
}

/** The teams the account is in; a member may leave one (its manager keeps it). */
function TeamsSection() {
  const lang = useAppStore((s) => s.lang)
  const account = useAppStore((s) => s.account)!
  const teams = useAppStore((s) => s.teams)
  const refreshTeams = useAppStore((s) => s.refreshTeams)
  const refreshCloud = useAppStore((s) => s.refreshCloud)
  const refreshSpecs = useAppStore((s) => s.refreshSpecs)
  const [notice, setNotice] = useState<Notice>(null)
  const mine = teams.filter((team) => team.member)

  const leave = async (id: number, name: string) => {
    const ok = await confirmDialog({
      title: t(lang, 'teamLeaveTitle').replace('{name}', name),
      body: <p>{t(lang, 'teamLeaveBody')}</p>,
      confirm: t(lang, 'teamLeave'),
      cancel: t(lang, 'cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await removeTeamMember(id, account.username)
      await refreshTeams()
      void refreshCloud()
      void refreshSpecs()
    } catch (e) {
      setNotice({ kind: 'error', key: 'actionFailed', detail: e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <section className="account-section">
      <h4>{t(lang, 'myTeams')}</h4>
      {mine.length === 0 && <div className="auth-hint">{t(lang, 'myTeamsNone')}</div>}
      {mine.map((team) => (
        <div key={team.id} className="account-team">
          <span className="account-team-name">{team.name}</span>
          <span className="auth-hint">
            {team.members.map((m) => m.display_name || m.username).join('、')}
          </span>
          {!team.manages && (
            <button className="cloud-link" onClick={() => void leave(team.id, team.name)}>
              {t(lang, 'teamLeave')}
            </button>
          )}
        </div>
      ))}
      <NoticeLine notice={notice} />
    </section>
  )
}
