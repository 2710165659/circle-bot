export interface Permission {
  type?: 0 | 1 | 2
  specify_role_ids?: string[]
  specify_user_ids?: string[]
}
