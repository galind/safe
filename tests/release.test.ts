import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'

function repository(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'safe-release-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  function git(...args: string[]) {
    return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Safe test')
  git('config', 'user.email', 'safe@example.invalid')
  git('commit', '-q', '--allow-empty', '-m', 'Initial commit')

  function validate(tag: string, sha = git('rev-parse', 'HEAD'), type = 'tag') {
    return spawnSync('bash', [resolve('scripts/release-version.sh')], {
      cwd,
      env: { ...env, GITHUB_REF_TYPE: type, GITHUB_REF_NAME: tag, GITHUB_SHA: sha },
      encoding: 'utf8',
    })
  }
  return { git, validate }
}

test('lightweight and annotated release tags supply the image version without npm metadata', (t) => {
  const { git, validate } = repository(t)
  git('tag', 'v0.0.0')
  assert.equal(validate('v0.0.0').stdout, '0.0.0\n')
  git('tag', 'v2.9.9')
  git('tag', '-a', 'v2.10.0', '-m', 'Release')
  git('tag', 'v3.0.0-rc.1')
  git('tag', 'v4.00.0')
  git('tag', 'v' + '9'.repeat(125) + '.1.1')
  const result = validate('v2.10.0')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, '2.10.0\n')
  assert.match(validate('v2.9.9').stderr, /Refusing to move latest back from v2\.10\.0/)
})

test('only lowercase v and three canonical decimal components are accepted', (t) => {
  const { validate } = repository(t)
  for (const tag of [
    '',
    '1.2.3',
    'V1.2.3',
    'release/v1.2.3',
    'v1',
    'v1.2',
    'v1.2.3.4',
    'v1a2b3',
    'v01.2.3',
    'v1.02.3',
    'v1.2.03',
    'v1.2.-1',
    'v1.2.3-beta',
    'v1.2.3+build',
    'v1.2.3 ',
    'v' + '9'.repeat(125) + '.1.1',
  ]) {
    const result = validate(tag)
    assert.equal(result.status, 1, tag)
    assert.equal(result.stdout, '', tag)
    assert.match(result.stderr, /Expected vX\.Y\.Z/, tag)
  }
})

test('publishing requires a real tag, the triggering commit and the current main tip to agree', (t) => {
  const { git, validate } = repository(t)
  const tag = 'v1.2.3'
  const first = git('rev-parse', 'HEAD')
  git('tag', tag)
  assert.match(validate(tag, first, 'branch').stderr, /require a Git tag/)
  git('commit', '-q', '--allow-empty', '-m', 'Advance main')
  assert.match(validate(tag, first).stderr, /tip of main/)
  assert.match(validate(tag).stderr, /no longer points/)
})
