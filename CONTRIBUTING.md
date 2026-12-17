# Contributing to Virtual Queue

Read [AGENTS.md](AGENTS.md) for project conventions and the [README](README.md#verify-the-workflow) for local checks.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) with a concise, imperative subject.

```text
<type>(<scope>): <summary>
```

Omit the scope when the change spans the project. Otherwise, use a short area such as `queue`, `staff`, `display`, `auth`, `db` or `docs`. Use lowercase types and scopes. Put context, migration impact and verification in the body when they help reviewers.

| Type | Use it for | Example |
| --- | --- | --- |
| `feat` | A new capability | `feat(queue): assign tickets across counters` |
| `fix` | A behavior correction | `fix(display): hide expired join codes` |
| `docs` | Documentation only | `docs: explain operator setup` |
| `test` | Tests and fixtures only | `test(auth): cover cross-company queue access` |
| `refactor` | Internal restructuring that preserves behavior | `refactor(staff): extract counter controls` |
| `perf` | A measurable performance improvement | `perf(queue): index waiting tickets` |
| `style` | Code formatting only | `style: format queue modules` |
| `build` | Build tooling or dependencies | `build: update QR dependencies` |
| `ci` | CI configuration | `ci: run browser tests on pull requests` |
| `chore` | Repository maintenance | `chore: tidy local ignore rules` |

Use `!` before the colon or a `BREAKING CHANGE:` footer for incompatible changes. Explain the impact and upgrade path. Files should follow the purpose of the commit, so a feature commit may include the migration, tests, and documentation that make it usable.
