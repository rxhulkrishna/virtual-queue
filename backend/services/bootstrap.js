import { createHash, randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { fail } from '../http/errors.js'
import { saveDetails, setPassword } from './staff-auth.js'

const digest = token => createHash('sha256').update(token).digest('hex')

function readLocalLink(file) {
  let fd
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const info = fstatSync(fd)
    if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077) || info.size > 256 ||
        (process.getuid && info.uid !== process.getuid())) {
      throw Error('The product admin setup file must be a private, owner-only file.')
    }
    const match = /^http:\/\/127\.0\.0\.1:\d+\/admin#([a-f0-9]{64})\n?$/.exec(readFileSync(fd, 'utf8'))
    if (!match) throw Error('Unexpected contents in the product admin setup file.')
    return match[1]
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

export function createBootstrap(repo, databaseFile) {
  const file = databaseFile + '.admin-setup.txt'
  return {
    prepare(origin) {
      repo.write(() => {
        if (repo.hasProductAdmin()) return
        const previous = readLocalLink(file)
        const { bootstrapHash, expiresAt } = repo.platformState()
        const now = repo.now()
        const reuse = previous && digest(previous) === bootstrapHash && expiresAt > now
        const token = reuse ? previous : randomBytes(32).toString('hex')
        if (previous) unlinkSync(file)
        writeFileSync(file, origin + '/admin#' + token + '\n', { flag: 'wx', mode: 0o600 })
        if (!reuse) repo.saveBootstrap(digest(token), now + 86400)
      })
    },
    activate({ token, username, password, email }) {
      return repo.write(() => {
        const { bootstrapHash, expiresAt } = repo.platformState()
        if (repo.hasProductAdmin() || expiresAt <= repo.now() || digest(token) !== bootstrapHash) {
          fail(410, 'This setup link is invalid or expired. Check the private setup file on the server.')
        }
        if (repo.account(username)) fail(409, 'This username is already in use.')
        if (!repo.installed()) repo.markInstalled('operator')
        repo.addAccount(username, 'product', null)
        if (email) saveDetails(repo, repo.account(username), { email })
        setPassword(repo, username, password)
        repo.audit(username, 'Created product administrator', username)
        repo.saveBootstrap(null, null)
        if (readLocalLink(file) === token) unlinkSync(file)
        return { username, role: 'product' }
      })
    }
  }
}
