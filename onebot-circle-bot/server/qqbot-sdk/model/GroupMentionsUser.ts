export interface GroupMentionsUser {
  id?: string
  username?: string
  bot?: boolean
  member_openid?: string
  member_role?: string
  member_nickname?: string
  is_you?: boolean
  scope?: 'all' | 'single'
}
