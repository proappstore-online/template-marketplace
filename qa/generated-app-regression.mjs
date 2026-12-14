/**
 * A template has intentional APPNAME placeholders, but an instantiated app must
 * pass the same static check and bundle normally. This fixture replaces every
 * source placeholder before running the generated app's check, typecheck and build.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
// Only the template itself has anything to check here: an app made from it has its own name, icons and text.
// The placeholder is split because creating an app replaces it in this file too.
if (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name !== 'APP' + 'NAME') {
  console.log('SKIP  not the template')
  process.exit(0)
}
const fixture = mkdtempSync(join(tmpdir(), 'template-marketplace-generated-'))
const textExtensions = new Set(['.html', '.js', '.json', '.md', '.mjs', '.ts', '.tsx', '.yaml', '.yml'])

function run(command, args) {
  // Invoke pnpm through Node so Windows does not need to spawn a .cmd file.
  if (command === 'pnpm') {
    args = [process.env.npm_execpath, ...args]
    command = process.execPath
  }
  const result = spawnSync(command, args, { cwd: fixture, encoding: 'utf8', env: process.env })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`)
}

function replaceAppName(directory, appName) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) replaceAppName(path, appName)
    else if (entry.isFile() && textExtensions.has(extname(entry.name))) {
      writeFileSync(path, readFileSync(path, 'utf8').replaceAll('APPNAME', appName))
    }
  }
}

try {
  cpSync(root, fixture, {
    recursive: true,
    filter: (source) => !['.git', 'dist', 'node_modules'].includes(basename(source)),
  })
  // Reuse the installed dependency links while keeping the generated workspace isolated.
  symlinkSync(join(root, 'node_modules'), join(fixture, 'node_modules'), 'junction')
  symlinkSync(join(root, 'web', 'node_modules'), join(fixture, 'web', 'node_modules'), 'junction')

  const appName = 'market-regression'
  replaceAppName(fixture, appName)
  assert.equal(readFileSync(join(fixture, 'web/src/api.ts'), 'utf8').includes('APPNAME'), false, 'generated source has no app-id placeholder')
  assert.equal(readFileSync(join(fixture, 'package.json'), 'utf8').includes('APPNAME'), false, 'generated workspace scripts target the replacement app id')

  const appSource = readFileSync(join(fixture, 'web/src/App.tsx'), 'utf8')
  const html = readFileSync(join(fixture, 'web/index.html'), 'utf8')
  const viteConfig = readFileSync(join(fixture, 'web/vite.config.ts'), 'utf8')
  assert.ok(appSource.indexOf('<ListingPage') < appSource.indexOf('if (!user) return <SignInFirst />'), 'the public catalogue remains available while signed out')
  assert.match(appSource, /<SignInButton app=\{app\}/, 'signed-out and sign-in-gated views keep a sign-in control')
  assert.match(appSource, /<AppShell app=\{app\} appName="market-regression" branding="app" access="local"/, 'the shell uses app-owned branding and opens without an account')
  assert.match(appSource, /label: 'Settings'/, 'the shell keeps profile, text-size and accessibility settings navigation')
  assert.doesNotMatch(appSource, /Built for ProAppStore|proappstore\.online/, 'the application UI has no forced platform attribution')
  assert.doesNotMatch(html, /ProAppStore/, 'generated HTML metadata is app-owned')
  assert.doesNotMatch(viteConfig, /ProAppStore/, 'generated PWA metadata is app-owned')

  run('pnpm', ['typecheck'])
  run('node', ['--no-warnings', 'qa/actions.mjs'])
  run('pnpm', ['build'])

  const manifest = JSON.parse(readFileSync(join(fixture, 'web/dist/manifest.webmanifest'), 'utf8'))
  // Keep these neutral placeholders recognized by PAS's default-icon detector,
  // so CLI/MCP provisioning personalizes them instead of preserving them as artwork.
  const iconHashes = {
    192: '5115a5755bf951f3e772d9d41d8203258bb44666ccd56763698e9b30a772cb2c',
    512: '13f7625cfa333cfd1d8c873e59d819e2206d6a514f3aff30141f86355cf85709',
  }
  const builtHtml = readFileSync(join(fixture, 'web/dist/index.html'), 'utf8')
  const manifestHref = builtHtml.match(/rel="manifest" href="([^"]+)"/)?.[1]
  assert(manifestHref, 'built HTML links to the install manifest')
  assert.equal(new URL(manifestHref, 'https://example.test').pathname, '/manifest.webmanifest')
  assert.deepEqual(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose]), [
    ['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable'],
  ])
  for (const icon of manifest.icons) assert.equal(icon.type, 'image/png')
  assert.deepEqual(
    readFileSync(join(fixture, 'web/dist/og-image.png')),
    readFileSync(join(root, 'web/public/og-image.png')),
    'preserve custom marketplace social artwork',
  )
  const iconRefs = manifest.icons.map(icon => [icon.src, Number(icon.sizes.split('x')[0])])
  for (const rel of ['icon', 'apple-touch-icon']) {
    const href = builtHtml.match(new RegExp(`<link rel="${rel}" href="([^"]+)"`))?.[1]
    assert(href, `built HTML includes ${rel}`)
    iconRefs.push([href, 192])
  }
  for (const [src, size] of iconRefs) {
    const url = new URL(src, 'https://example.test')
    assert(url.search, 'invalidate cached F icons')
    const bytes = readFileSync(join(fixture, 'web/dist', url.pathname))
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16), size)
    assert.equal(bytes.readUInt32BE(20), size)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), iconHashes[size])
  }
  assert.deepEqual(
    { name: manifest.name, short_name: manifest.short_name, description: manifest.description },
    { name: appName, short_name: appName, description: 'Browse listings, save favourites, send requests and message owners.' },
    'the generated PWA manifest has app-owned identity and description',
  )
  console.log('PASS  APPNAME-replaced generated app preserves public/sign-in/shell controls, app-owned metadata, and build')
} finally {
  rmSync(fixture, { recursive: true, force: true })
}
