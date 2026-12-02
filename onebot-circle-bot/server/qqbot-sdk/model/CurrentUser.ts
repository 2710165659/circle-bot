export interface CurrentUser {
  id: string
  username: string
  avatar: string
  bot?: boolean
  union_openid?: string
  union_user_account?: string
}
