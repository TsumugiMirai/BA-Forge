import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '../state/store'
import type { AdminAccount, AdminOverview, AdminTeam } from '../cloud/account'
import {
  addTeamMember,
  adminDeleteAccount,
  adminOverview,
  adminResetPassword,
  adminSetRole,
  createTeam,
  deleteTeam,
  removeTeamMember,
  renameTeam,
} from '../cloud/account'
import { CloudAuthError, CloudHttpError } from '../cloud/rest'
import { isAdmin, isSuper } from '../auth/auth'
import { AuthGate } from '../auth/AuthForm'
import { alertDialog, confirmDialog, openDialog, promptDialog } from '../ui/dialogs'
import type { UiStringKey } from '../ui/i18n'
import { t } from '../ui/i18n'
import './admin.css'

type Notice = { kind: 'ok' | 'error'; key: UiStringKey; detail?: string } | null

const ROLE_KEY: Record<AdminAccount['role'], UiStringKey> = {
  superadmin: 'roleSuper',
  admin: 'roleAdmin',
  member: 'roleMember',
}

function failure(e: unknown): Notice {
  if (e instanceof CloudAuthError) return null
  if (e instanceof CloudHttpError) {
    if (e.reason === 'password') return { kind: 'error', key: 'registerPassword' }
    if (e.reason === 'name') return { kind: 'error', key: 'teamNameNeeded' }
    if (e.reason === 'super' || e.reason === 'admin' || e.reason === 'not_manager')
      return { kind: 'error', key: 'notAllowed' }
  }
  return { kind: 'error', key: 'actionFailed', detail: e instanceof Error ? e.message : String(e) }
}

/**
 * Account management (#admin), for admins: the teams (an admin makes one
 * and manages its members; nothing is shared outside a team) and every
 * account. Only the super administrator changes roles, resets passwords and
 * deletes accounts.
 */
export function AdminPage() {
  const lang = useAppStore((s) => s.lang)
  const account = useAppStore((s) => s.account)
  const authed = useAppStore((s) => s.authed)
  const refreshTeams = useAppStore((s) => s.refreshTeams)
  const refreshCloud = useAppStore((s) => s.refreshCloud)
  const refreshSpecs = useAppStore((s) => s.refreshSpecs)
  const [data, setData] = useState<AdminOverview | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  const [teamName, setTeamName] = useState('')

  const run = useCallback(
    async (action: () => Promise<AdminOverview | void>, done?: UiStringKey, spacesChanged = false) => {
      setBusy(true)
      setNotice(null)
      try {
        const next = await action()
        if (next) setData(next)
        if (done) setNotice({ kind: 'ok', key: done })
        if (spacesChanged) {
          void refreshTeams()
          void refreshCloud()
          void refreshSpecs()
        }
      } catch (e) {
        setNotice(failure(e))
      } finally {
        setBusy(false)
      }
    },
    [refreshTeams, refreshCloud, refreshSpecs],
  )

  const admin = isAdmin(account)
  useEffect(() => {
    if (admin) void run(adminOverview)
  }, [admin, run])

  if (!authed) return <AuthGate reason="authGateAdmin" />
  if (!account) return null
  if (!admin) return <div className="admin-page saved-hint">{t(lang, 'notAllowed')}</div>

  const superAdmin = isSuper(account)
  const nameOf = (username: string | null) => {
    if (!username) return '—'
    const a = data?.accounts.find((x) => x.username === username)
    return a ? a.display_name || a.username : username
  }

  return (
    <div className="admin-page">
      <h2>{t(lang, 'adminPage')}</h2>
      {notice && (
        <div className={notice.kind === 'error' ? 'saved-error' : 'cloud-ok'}>
          {t(lang, notice.key)}
          {notice.detail ? `: ${notice.detail}` : ''}
        </div>
      )}

      <section className="admin-section">
        <h3>{t(lang, 'teamsTitle')}</h3>
        <form
          className="admin-row-form"
          onSubmit={(e) => {
            e.preventDefault()
            const name = teamName.trim()
            if (!name) return
            void run(() => createTeam(name), 'teamCreated', true).then(() => setTeamName(''))
          }}
        >
          <input
            className="cloud-input"
            placeholder={t(lang, 'teamNew')}
            value={teamName}
            maxLength={40}
            onChange={(e) => setTeamName(e.target.value)}
          />
          <button className="auth-small" type="submit" disabled={busy || !teamName.trim()}>
            {t(lang, 'teamCreate')}
          </button>
        </form>
        {data && data.teams.length === 0 && <div className="saved-hint">{t(lang, 'teamsNone')}</div>}
        <div className="admin-teams">
          {data?.teams.map((team) => (
            <TeamBlock key={team.id} team={team} data={data} busy={busy} run={run} nameOf={nameOf} />
          ))}
        </div>
      </section>

      <section className="admin-section">
        <h3>
          {t(lang, 'membersTitle')} <span className="admin-count">{data?.accounts.length ?? ''}</span>
        </h3>
        <div className="admin-accounts">
          {data?.accounts.map((a) => (
            <AccountRow key={a.username} a={a} data={data} me={account.username} superAdmin={superAdmin} busy={busy} run={run} />
          ))}
        </div>
      </section>
    </div>
  )
}

type Run = (action: () => Promise<AdminOverview | void>, done?: UiStringKey, spacesChanged?: boolean) => Promise<void>

function TeamBlock({
  team,
  data,
  busy,
  run,
  nameOf,
}: {
  team: AdminTeam
  data: AdminOverview
  busy: boolean
  run: Run
  nameOf(username: string | null): string
}) {
  const lang = useAppStore((s) => s.lang)
  const [name, setName] = useState(team.name)
  const [adding, setAdding] = useState('')
  useEffect(() => setName(team.name), [team.name])
  const outside = data.accounts.filter((a) => !team.members.includes(a.username))

  const remove = async () => {
    const ok = await confirmDialog({
      title: t(lang, 'teamDeleteTitle').replace('{name}', team.name),
      body: <p>{t(lang, 'teamDeleteBody')}</p>,
      confirm: t(lang, 'delete'),
      cancel: t(lang, 'cancel'),
      danger: true,
    })
    if (ok) await run(() => deleteTeam(team.id), 'teamDeleted', true)
  }

  return (
    <div className="admin-team">
      <div className="admin-team-head">
        {team.manages ? (
          <form
            className="admin-row-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim() && name.trim() !== team.name) void run(() => renameTeam(team.id, name.trim()), undefined, true)
            }}
          >
            <input className="cloud-input admin-team-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            {name.trim() !== team.name && (
              <button className="auth-small" type="submit" disabled={busy || !name.trim()}>
                {t(lang, 'save')}
              </button>
            )}
          </form>
        ) : (
          <b className="admin-team-title">{team.name}</b>
        )}
        <span className="admin-meta">
          {t(lang, 'teamManager')} {nameOf(team.created_by)} · {team.cards} {t(lang, 'cardsUnit')} · {team.specs}{' '}
          {t(lang, 'specsUnit')}
        </span>
        {team.manages && (
          <button className="cloud-link danger" disabled={busy} onClick={() => void remove()}>
            {t(lang, 'teamDelete')}
          </button>
        )}
      </div>
      <div className="admin-members-row">
        {team.members.map((username) => (
          <span key={username} className="admin-chip">
            {nameOf(username)}
            {team.manages && (
              <button
                title={t(lang, 'remove')}
                aria-label={t(lang, 'remove')}
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => {
                      await removeTeamMember(team.id, username)
                      return adminOverview()
                    },
                    undefined,
                    true,
                  )
                }
              >
                ×
              </button>
            )}
          </span>
        ))}
        {team.manages && outside.length > 0 && (
          <span className="admin-add">
            <select className="cloud-input" value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">{t(lang, 'teamAddMember')}</option>
              {outside.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.display_name ? `${a.display_name} (${a.username})` : a.username}
                </option>
              ))}
            </select>
            <button
              className="auth-small"
              disabled={busy || !adding}
              onClick={() => void run(() => addTeamMember(team.id, adding), undefined, true).then(() => setAdding(''))}
            >
              {t(lang, 'add')}
            </button>
          </span>
        )}
      </div>
    </div>
  )
}

function AccountRow({
  a,
  data,
  me,
  superAdmin,
  busy,
  run,
}: {
  a: AdminAccount
  data: AdminOverview
  me: string
  superAdmin: boolean
  busy: boolean
  run: Run
}) {
  const lang = useAppStore((s) => s.lang)
  const self = a.username === me
  const manageable = superAdmin && !self && a.role !== 'superadmin'
  const teamNames = a.teams.map((id) => data.teams.find((x) => x.id === id)?.name ?? `#${id}`)

  const resetPassword = async () => {
    const pw = await promptDialog({
      title: t(lang, 'resetPassword'),
      body: <p>{t(lang, 'resetPasswordPrompt').replace('{name}', a.username)}</p>,
      confirm: t(lang, 'resetPassword'),
      cancel: t(lang, 'cancel'),
    })
    if (pw == null) return
    if (pw.length < 6) return alertDialog({ title: t(lang, 'registerPassword'), ok: t(lang, 'ok') })
    await run(async () => void (await adminResetPassword(a.username, pw)), 'resetPasswordDone')
  }

  const removeAccount = async () => {
    const answer = await openDialog({
      title: t(lang, 'accountDeleteTitle').replace('{name}', a.display_name || a.username),
      body: (
        <p>
          {t(lang, 'accountDeleteBody')
            .replace('{cards}', String(a.cards))
            .replace('{specs}', String(a.specs))}
        </p>
      ),
      check: { label: t(lang, 'accountDeleteKeep'), value: true },
      choices: [
        { key: 'cancel', label: t(lang, 'cancel') },
        { key: 'delete', label: t(lang, 'accountDelete'), kind: 'danger' },
      ],
    })
    if (answer.key !== 'delete') return
    await run(() => adminDeleteAccount(a.username, answer.checked), 'accountDeleted', true)
  }

  return (
    <div className="admin-account">
      <span className="account-avatar">{(a.display_name || a.username).slice(0, 1)}</span>
      <span className="admin-account-name">
        <b>
          {a.display_name || a.username}
          {self && <span className="admin-meta"> {t(lang, 'you')}</span>}
        </b>
        <span className="admin-meta">
          {a.username} · {new Date(a.created_at).toLocaleDateString()} · {a.cards} {t(lang, 'cardsUnit')} · {a.specs}{' '}
          {t(lang, 'specsUnit')}
          {teamNames.length > 0 && ` · ${teamNames.join('、')}`}
        </span>
      </span>
      <span className={`role-badge ${a.role}`}>{t(lang, ROLE_KEY[a.role])}</span>
      {manageable && (
        <span className="admin-actions">
          <button
            className="cloud-link"
            disabled={busy}
            onClick={() => void run(() => adminSetRole(a.username, a.role === 'admin' ? 'member' : 'admin'))}
          >
            {t(lang, a.role === 'admin' ? 'makeMember' : 'makeAdmin')}
          </button>
          <button className="cloud-link" disabled={busy} onClick={() => void resetPassword()}>
            {t(lang, 'resetPassword')}
          </button>
          <button className="cloud-link danger" disabled={busy} onClick={() => void removeAccount()}>
            {t(lang, 'accountDelete')}
          </button>
        </span>
      )}
    </div>
  )
}
