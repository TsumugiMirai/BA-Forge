import { useAppStore } from '../state/store'
import type { Space } from '../cloud/spaces'
import { isSuper } from '../auth/auth'
import { t } from './i18n'

/** The spaces the library and the specializations page can show: the
 *  account's own, each of its teams, and for the super administrator
 *  everything. Not shown when the account has only its own space. */
export function SpaceSwitch({ counts, className }: { counts?: Map<Space, number>; className?: string }) {
  const lang = useAppStore((s) => s.lang)
  const account = useAppStore((s) => s.account)
  const teams = useAppStore((s) => s.teams)
  const space = useAppStore((s) => s.space)
  const setSpace = useAppStore((s) => s.setSpace)

  const superAdmin = isSuper(account)
  // the super administrator sees every team, but lists only its own here
  const shown = teams.filter((team) => team.member)
  if (shown.length === 0 && !superAdmin) return null

  const item = (value: Space, label: string) => (
    <button
      key={String(value)}
      role="tab"
      aria-selected={space === value}
      className={space === value ? 'active' : ''}
      onClick={() => setSpace(value)}
    >
      <span className="space-name">{label}</span>
      {counts && <span className="space-count">{counts.get(value) ?? 0}</span>}
    </button>
  )

  return (
    <div className={`space-switch ${className ?? ''}`} role="tablist" aria-label={t(lang, 'spaceLabel')}>
      {item('mine', t(lang, 'spaceMine'))}
      {shown.map((team) => item(team.id, team.name))}
      {superAdmin && item('all', t(lang, 'spaceAll'))}
    </div>
  )
}
