// Account and team functions on the server (/rpc/…, see server/schema.sql):
// the logged-in account's own details and teams, and the account management
// page (accounts, teams).

import type { Account } from '../auth/auth'
import { keepLogin, parseAccount } from '../auth/auth'
import { CloudHttpError, rpc } from './rest'

/** who the login token belongs to */
export async function fetchMe(): Promise<Account | null> {
  return parseAccount(await rpc<unknown>('me'))
}

export async function saveDisplayName(displayName: string): Promise<Account | null> {
  return parseAccount(await rpc<unknown>('set_display_name', { display_name: displayName }))
}

export type PasswordChangeResult = 'ok' | 'wrong' | 'password' | 'error'

/** Change the password; the server signs every other browser out and
 *  answers with a new login for this one. */
export async function changePassword(oldPassword: string, newPassword: string): Promise<PasswordChangeResult> {
  try {
    const answer = await rpc<unknown>('change_password', { old_password: oldPassword, new_password: newPassword })
    keepLogin(answer)
    return 'ok'
  } catch (e) {
    if (e instanceof CloudHttpError) {
      if (e.status === 403) return 'wrong'
      if (e.reason === 'password') return 'password'
    }
    return 'error'
  }
}

export interface TeamMember {
  username: string
  display_name: string
}

/** a team the account is in (the super administrator: every team) */
export interface Team {
  id: number
  name: string
  /** the admin who made it; it manages the team */
  created_by: string | null
  /** the account may rename it and change its members */
  manages: boolean
  /** the account is a member (the super administrator sees teams it is not in) */
  member: boolean
  members: TeamMember[]
}

export function myTeams(): Promise<Team[]> {
  return rpc<Team[]>('my_teams')
}

/** leave a team (or, for its manager, take someone out of it) */
export async function removeTeamMember(teamId: number, username: string): Promise<void> {
  await rpc<boolean>('remove_team_member', { team_id: teamId, username })
}

export type Role = Account['role']

export interface AdminAccount {
  username: string
  display_name: string
  role: Role
  created_at: string
  /** cards and specializations it made */
  cards: number
  specs: number
  /** ids of the teams it is in */
  teams: number[]
}

export interface AdminTeam {
  id: number
  name: string
  created_by: string | null
  created_at: string
  manages: boolean
  cards: number
  specs: number
  /** usernames */
  members: string[]
}

export interface AdminOverview {
  accounts: AdminAccount[]
  teams: AdminTeam[]
}

/** admins and the super administrator */
export function adminOverview(): Promise<AdminOverview> {
  return rpc<AdminOverview>('admin_overview')
}

/** super administrator only */
export function adminSetRole(username: string, role: 'admin' | 'member'): Promise<AdminOverview> {
  return rpc<AdminOverview>('admin_set_role', { username, role })
}

/** super administrator only; signs that account out everywhere */
export function adminResetPassword(username: string, newPassword: string): Promise<boolean> {
  return rpc<boolean>('admin_reset_password', { username, new_password: newPassword })
}

/** super administrator only; with keepData its own cards and specializations
 *  pass to the super administrator, else they are deleted (team ones always
 *  pass on) */
export function adminDeleteAccount(username: string, keepData: boolean): Promise<AdminOverview> {
  return rpc<AdminOverview>('admin_delete_account', { username, keep_data: keepData })
}

/** admins: a new team, managed by whoever makes it */
export function createTeam(name: string): Promise<AdminOverview> {
  return rpc<AdminOverview>('create_team', { name })
}

export function renameTeam(teamId: number, name: string): Promise<AdminOverview> {
  return rpc<AdminOverview>('rename_team', { team_id: teamId, name })
}

/** its cards and specializations go back to their makers; nothing is deleted */
export function deleteTeam(teamId: number): Promise<AdminOverview> {
  return rpc<AdminOverview>('delete_team', { team_id: teamId })
}

export function addTeamMember(teamId: number, username: string): Promise<AdminOverview> {
  return rpc<AdminOverview>('add_team_member', { team_id: teamId, username })
}
