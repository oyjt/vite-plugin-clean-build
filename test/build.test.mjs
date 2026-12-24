import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, access, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build, createLogger } from 'vite'
import CleanBuild from 'vite-plugin-clean-build'

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'clean-build-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'app')
  await mkdir(path.join(root, 'public/images'), { recursive: true })
  await writeFile(path.join(root, 'index.html'), '<html><body>Test</body></html>')
  for (const name of ['images/logo.png', 'images/remove.png', '.remove']) {
    await writeFile(path.join(root, 'public', name), 'fixture')
  }
  return { dir, root }
}

function emitAssets(names) {
  return {
    name: 'emit-test-assets',
    generateBundle() {
      for (const fileName of names) this.emitFile({ type: 'asset', fileName, source: fileName })
    },
  }
}

const exists = async file => {
  try { await access(file); return true } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

const mockLogger = t => {
  const logger = createLogger()
  return {
    logger,
    info: t.mock.method(logger, 'info', () => {}),
    error: t.mock.method(logger, 'error', () => {}),
  }
}

const pluginLogs = mock => mock.mock.calls
  .map(call => call.arguments[0])
  .filter(message => message.startsWith('[vite-plugin-clean-build]'))

for (const outDir of ['dist', 'release', 'absolute']) {
  test(`cleans resolved ${outDir} output and preserves exclusions`, async t => {
    const { dir, root } = await fixture(t)
    const output = outDir === 'absolute' ? path.join(dir, 'output') : outDir
    await build({
      configFile: false, root, logLevel: 'silent',
      build: { outDir: output, emptyOutDir: true },
      plugins: [CleanBuild({ patterns: ['images/**', '!images', '!images/logo.png', '.remove'] })],
    })
    const target = path.resolve(root, output)
    assert.equal(await exists(path.join(target, 'images/remove.png')), false)
    assert.equal(await exists(path.join(target, '.remove')), false)
    assert.equal(await exists(path.join(target, 'images/logo.png')), true)
    assert.equal(await exists(path.join(target, 'index.html')), true)
  })
}

for (const absolute of [false, true]) {
  test(`explicit ${absolute ? 'absolute' : 'relative'} outputDir keeps its meaning`, async t => {
    const { dir, root } = await fixture(t)
    const target = path.join(dir, 'explicit')
    await mkdir(target)
    await writeFile(path.join(target, 'remove.txt'), 'fixture')
    await build({
      configFile: false, root, logLevel: 'silent',
      plugins: [CleanBuild({
        outputDir: absolute ? target : path.relative(process.cwd(), target),
        patterns: ['remove.txt'],
      })],
    })
    assert.equal(await exists(path.join(target, 'remove.txt')), false)
    assert.equal(await exists(path.join(root, 'dist/images/remove.png')), true)
  })
}

test('empty patterns do not delete files', async t => {
  const { root } = await fixture(t)
  await build({ configFile: false, root, logLevel: 'silent', plugins: [CleanBuild()] })
  assert.equal(await exists(path.join(root, 'dist/images/remove.png')), true)
})

test('failed builds do not clean existing output', async t => {
  const { root } = await fixture(t)
  const target = path.join(root, 'dist/keep.txt')
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, 'keep')
  await writeFile(path.join(root, 'index.html'), '<script type="module" src="/missing.js"></script>')

  await assert.rejects(build({
    configFile: false, root, logLevel: 'silent', build: { emptyOutDir: false },
    plugins: [CleanBuild({ patterns: ['keep.txt'] })],
  }))
  assert.equal(await exists(target), true)
})

test('watch builds clean after each output', { timeout: 15000 }, async t => {
  // Register before fixture() so the watcher closes before directory removal.
  let watcher
  t.after(() => watcher?.close())
  const { root } = await fixture(t)
  const target = path.join(root, 'dist/remove.txt')
  const html = path.join(root, 'dist/index.html')
  watcher = await build({
    configFile: false, root, logLevel: 'silent', build: { watch: {} },
    plugins: [
      emitAssets(['remove.txt']),
      CleanBuild({ patterns: ['remove.txt'] }),
    ],
  })

  await new Promise((resolve, reject) => {
    let rebuilt = false
    watcher.on('event', async event => {
      if (event.code === 'ERROR') return reject(event.error)
      if (event.code !== 'END') return
      try {
        assert.match(await readFile(html, 'utf8'), rebuilt ? /Updated/ : /Test/)
        assert.equal(await exists(target), false)
        if (rebuilt) return resolve()
        rebuilt = true
        await writeFile(path.join(root, 'index.html'), '<html><body>Updated</body></html>')
      } catch (error) {
        reject(error)
      }
    })
  })
})

test('explicit undefined options use defaults and stay quiet', async t => {
  const { root } = await fixture(t)
  const { logger, info } = mockLogger(t)
  await build({
    configFile: false, root, logLevel: 'silent', customLogger: logger,
    plugins: [CleanBuild({ outputDir: undefined, patterns: undefined, verbose: undefined })],
  })
  assert.equal(await exists(path.join(root, 'dist/images/remove.png')), true)
  assert.deepEqual(pluginLogs(info), [])
})

test('verbose logs deleted directory paths', async t => {
  const { root } = await fixture(t)
  const { logger, info } = mockLogger(t)
  const target = path.join(await realpath(root), 'dist/images')
  await build({
    configFile: false, root, logLevel: 'silent', customLogger: logger,
    plugins: [CleanBuild({ patterns: ['images'], verbose: true })],
  })
  assert.equal(await exists(target), false)
  assert.deepEqual(pluginLogs(info), [
    `[vite-plugin-clean-build] Removed 1 path:\n  - ${target}`,
  ])
})

test('cleaned files are removed from the build output', async t => {
  const { root } = await fixture(t)
  const result = await build({
    configFile: false, root, logLevel: 'silent',
    plugins: [
      emitAssets(['assets/worker-abc.js', 'assets/keep.js']),
      CleanBuild({ patterns: ['assets/worker-*.js'] }),
    ],
  })
  const files = result.output.map(item => item.fileName).sort()
  assert.deepEqual(files, ['assets/keep.js', 'index.html'])
  assert.equal(await exists(path.join(root, 'dist/assets/worker-abc.js')), false)
  assert.equal(await exists(path.join(root, 'dist/assets/keep.js')), true)
})

test('explicit outputDir cleanup does not prune bundle entries', async t => {
  const { dir, root } = await fixture(t)
  const target = path.join(dir, 'other')
  await mkdir(target)
  await writeFile(path.join(target, 'index.html'), 'old')
  const result = await build({
    configFile: false, root, logLevel: 'silent',
    plugins: [CleanBuild({ outputDir: target, patterns: ['*.html'] })],
  })
  assert.equal(await exists(path.join(target, 'index.html')), false)
  assert.deepEqual(result.output.map(item => item.fileName), ['index.html'])
  assert.equal(await exists(path.join(root, 'dist/index.html')), true)
})

test('verbose logs when no files match', async t => {
  const { root } = await fixture(t)
  const { logger, info } = mockLogger(t)
  await build({
    configFile: false, root, logLevel: 'silent', customLogger: logger,
    plugins: [CleanBuild({ patterns: ['missing.txt'], verbose: true })],
  })
  assert.equal(await exists(path.join(root, 'dist/images/remove.png')), true)
  assert.deepEqual(pluginLogs(info), [
    '[vite-plugin-clean-build] No matching paths found.',
  ])
})

test('outside paths are protected and cleanup errors remain non-fatal', async t => {
  const { root } = await fixture(t)
  const outside = path.join(root, 'keep.txt')
  await writeFile(outside, 'keep')
  const { logger, error } = mockLogger(t)
  await build({
    configFile: false, root, logLevel: 'silent', customLogger: logger,
    plugins: [CleanBuild({ patterns: ['../keep.txt'] })],
  })
  assert.equal(await exists(outside), true)
  assert.equal(error.mock.callCount(), 1)
  assert.match(error.mock.calls[0].arguments[0], /^\[vite-plugin-clean-build\] Cleanup failed:/)
})

test('failed cleanup leaves the bundle unchanged and protects outside files', async t => {
  const { root } = await fixture(t)
  const { logger, error } = mockLogger(t)
  const result = await build({
    configFile: false, root, logLevel: 'silent', customLogger: logger,
    plugins: [
      emitAssets(['extra.txt']),
      CleanBuild({ patterns: ['index.html', 'extra.txt', '../index.html'] }),
    ],
  })
  assert.equal(error.mock.callCount(), 1)
  assert.equal(await exists(path.join(root, 'index.html')), true)
  assert.deepEqual(result.output.map(item => item.fileName).sort(), ['extra.txt', 'index.html'])
})

test('silent suppresses verbose and error logs', async t => {
  const { root } = await fixture(t)
  const { logger, info, error } = mockLogger(t)
  await build({
    configFile: false, root, logLevel: 'silent', customLogger: logger,
    plugins: [CleanBuild({ patterns: ['../missing.txt'], verbose: true, silent: true })],
  })
  assert.deepEqual(pluginLogs(info), [])
  assert.deepEqual(pluginLogs(error), [])
})

for (const cleanCustom of [true, false]) {
  test(`custom output keeps bundle in sync when cleaning ${cleanCustom ? 'custom' : 'dist'}`, async t => {
    const { root } = await fixture(t)
    const dir = path.join(root, 'custom')
    const dist = path.join(root, 'dist')
    await mkdir(dist)
    await writeFile(path.join(dist, 'index.html'), 'old')
    const result = await build({
      configFile: false, root, logLevel: 'silent',
      build: { emptyOutDir: false, rollupOptions: { output: { dir } } },
      plugins: [CleanBuild({ outputDir: cleanCustom ? dir : undefined, patterns: ['index.html'] })],
    })
    assert.equal(await exists(path.join(dist, 'index.html')), cleanCustom)
    assert.equal(await exists(path.join(dir, 'index.html')), !cleanCustom)
    assert.deepEqual(result.output.map(item => item.fileName), cleanCustom ? [] : ['index.html'])
  })
}

test('cleanup in a subdirectory prunes only its own files', async t => {
  const { root } = await fixture(t)
  const names = ['assets/x.map', 'other/x.map']
  const result = await build({
    configFile: false, root, logLevel: 'silent',
    plugins: [
      emitAssets(names),
      CleanBuild({ outputDir: path.join(root, 'dist/assets'), patterns: ['*.map'] }),
    ],
  })
  assert.deepEqual(result.output.map(item => item.fileName).sort(), ['index.html', 'other/x.map'])
  for (const name of names) assert.equal(await exists(path.join(root, 'dist', name)), name === names[1])
})

test('removing a directory prunes descendants but preserves similarly named siblings', async t => {
  const { root } = await fixture(t)
  const names = ['assets/worker/a.js', 'assets/worker/sub/b.js', 'assets/worker-backup/c.js']
  const result = await build({
    configFile: false, root, logLevel: 'silent',
    plugins: [
      emitAssets(names),
      CleanBuild({ patterns: ['assets/worker'] }),
    ],
  })
  assert.deepEqual(result.output.map(item => item.fileName).sort(), [names[2], 'index.html'])
  for (const name of names) assert.equal(await exists(path.join(root, 'dist', name)), name === names[2])
})

test('earlier plugins can read generated assets before cleanup', async t => {
  const { root } = await fixture(t)
  const target = path.join(root, 'dist/app.map')
  let source
  await build({
    configFile: false, root, logLevel: 'silent',
    plugins: [
      emitAssets(['app.map']),
      {
        name: 'read-map',
        generateBundle(_, bundle) {
          source = bundle['app.map'].source
        },
      },
      CleanBuild({ patterns: ['*.map'] }),
    ],
  })
  assert.equal(source, 'app.map')
  assert.equal(await exists(target), false)
})
