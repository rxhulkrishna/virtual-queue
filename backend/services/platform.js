import { fail } from '../http/errors.js'
import { changeAccount } from './operator.js'

export function createPlatform(repo) {
  return (principal, change) => {
    if (principal.role !== 'product') fail(403, 'Product administrator access is required.')
    if (!change) return repo.read(() => repo.platformSnapshot())
    return repo.write(() => {
      const { action, args, revision } = change
      if (repo.platformState().revision !== revision) {
        fail(409, 'Companies or accounts have changed. Refresh before saving again.')
      }
      const setupToken = changeAccount(repo, action, args)
      return { ...repo.platformSnapshot(), setupToken }
    })
  }
}
