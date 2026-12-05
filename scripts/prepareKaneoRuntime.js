/**
 * Stage the bundled local Kaneo runtime.
 *
 * Output layout:
 *   resources/kaneo-runtime/<platform>-<arch>/
 *     manifest.json
 *     node/bin/node
 *     api/{dist,drizzle,node_modules,package.json}
 *     mcp/{dist,node_modules,package.json}
 *     postgres/{bin,lib,share}
 *
 * Environment overrides:
 *   KANEO_RUNTIME_PLATFORM / KANEO_RUNTIME_ARCH
 *   KANEO_RUNTIME_NODE_BIN        explicit Node executable
 *   KANEO_POSTGRES_ARCHIVE        pre-downloaded .txz PostgreSQL archive
 *   KANEO_POSTGRES_VERSION        default 16.2.0
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const vendor = path.join(root, 'vendor', 'kaneo');
const platform = process.env.KANEO_RUNTIME_PLATFORM || process.platform;
const arch = process.env.KANEO_RUNTIME_ARCH || process.arch;
const postgresVersion = process.env.KANEO_POSTGRES_VERSION || '16.2.0';
const cacheDir = path.join(root, '.cache', 'kaneo-runtime');
const outDir = path.join(root, 'resources', 'kaneo-runtime', `${platform}-${arch}`);
const tempRoot = path.join(cacheDir, `stage-${process.pid}`);

const run = (command, args, options = {}) => {
  execFileSync(command, args, { stdio: 'inherit', cwd: root, ...options });
};

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });

const copy = (from, to, options = {}) => {
  ensureDir(path.dirname(to));
  fs.cpSync(from, to, { recursive: true, dereference: true, ...options });
};

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const findNodeBinary = () => {
  const explicit = process.env.KANEO_RUNTIME_NODE_BIN;
  if (explicit && fs.existsSync(explicit)) return explicit;

  const bundles = [
    process.env.AIONUI_BACKEND_LOCAL_BUNDLE_DIR,
    path.join(root, 'resources', 'bundled-aioncore', `${platform}-${arch}`),
    '/tmp/aioncore-local-bundle',
  ].filter(Boolean);

  for (const bundle of bundles) {
    const managed = path.join(bundle, 'managed-resources', 'node');
    if (!fs.existsSync(managed)) continue;
    for (const entry of fs.readdirSync(managed, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(managed, entry.name, 'bin', platform === 'win32' ? 'node.exe' : 'node');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  throw new Error('Node runtime not found. Set KANEO_RUNTIME_NODE_BIN or stage bundled-aioncore first.');
};

const downloadPostgres = async () => {
  if (platform !== 'linux' || arch !== 'x64') {
    throw new Error(`PostgreSQL runtime is not staged for ${platform}-${arch} yet`);
  }
  if (process.env.KANEO_POSTGRES_ARCHIVE) {
    return process.env.KANEO_POSTGRES_ARCHIVE;
  }
  ensureDir(cacheDir);
  const jar = path.join(cacheDir, `postgres-linux-x64-${postgresVersion}.jar`);
  const archive = path.join(cacheDir, `postgres-linux-x64-${postgresVersion}.txz`);
  if (!fs.existsSync(archive)) {
    if (!fs.existsSync(jar)) {
      const url = `https://repo1.maven.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-linux-amd64/${postgresVersion}/embedded-postgres-binaries-linux-amd64-${postgresVersion}.jar`;
      console.log(`[kaneo-runtime] downloading ${url}`);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`PostgreSQL download failed: HTTP ${response.status}`);
      fs.writeFileSync(jar, Buffer.from(await response.arrayBuffer()));
    }
    const unzip = spawnSync('unzip', ['-q', '-o', jar, 'postgres-linux-x86_64.txz', '-d', cacheDir], {
      stdio: 'inherit',
    });
    if (unzip.status !== 0) throw new Error('Failed to extract the PostgreSQL archive');
    fs.renameSync(path.join(cacheDir, 'postgres-linux-x86_64.txz'), archive);
  }
  return archive;
};

/**
 * Deploy one pnpm workspace package and copy its runtime files.
 *
 * `cp -a` preserves pnpm's relative store links. Node resolves a package
 * through its real `.pnpm/...` path, where sibling dependencies are linked;
 * dereferencing flattens that layout and breaks peer resolution.
 */
const stageDeploy = (filter, deployDir, targetDir, entries) => {
  run('pnpm', ['--filter', filter, 'deploy', '--prod', '--legacy', deployDir], { cwd: vendor });
  ensureDir(targetDir);
  for (const entry of entries) {
    const source = path.join(deployDir, entry);
    if (!fs.existsSync(source)) continue;
    const target = path.join(targetDir, entry);
    if (fs.statSync(source).isDirectory()) {
      const cp = spawnSync('cp', ['-a', source, target], { stdio: 'inherit' });
      if (cp.status !== 0) throw new Error(`Failed to copy ${filter} ${entry}`);
    } else {
      copy(source, target);
    }
  }
};

const main = async () => {
  if (!fs.existsSync(path.join(vendor, 'package.json'))) {
    throw new Error('vendor/kaneo is missing');
  }
  if (!fs.existsSync(path.join(vendor, 'apps', 'api', 'dist', 'index.js'))) {
    run('pnpm', ['--filter', '@kaneo/permissions', '--filter', '@kaneo/mcp', '--filter', '@kaneo/api', 'build'], {
      cwd: vendor,
    });
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(tempRoot, { recursive: true, force: true });
  ensureDir(outDir);
  ensureDir(tempRoot);

  const nodeBinary = findNodeBinary();
  const nodeDir = path.join(outDir, 'node', 'bin');
  ensureDir(nodeDir);
  fs.copyFileSync(nodeBinary, path.join(nodeDir, platform === 'win32' ? 'node.exe' : 'node'));
  fs.chmodSync(path.join(nodeDir, path.basename(nodeBinary)), 0o755);

  stageDeploy('@kaneo/api', path.join(tempRoot, 'api'), path.join(outDir, 'api'), [
    'dist',
    'drizzle',
    'node_modules',
    'package.json',
  ]);
  // Role personas are read at runtime by the agents-config routes. esbuild
  // does not embed them, so ship the source templates next to the bundle.
  copy(
    path.join(vendor, 'apps', 'api', 'src', 'agent', 'agents', 'templates'),
    path.join(outDir, 'api', 'dist', 'templates')
  );
  stageDeploy('@kaneo/mcp', path.join(tempRoot, 'mcp'), path.join(outDir, 'mcp'), [
    'dist',
    'node_modules',
    'package.json',
  ]);

  const pgArchive = await downloadPostgres();
  const pgExtract = path.join(tempRoot, 'postgres');
  ensureDir(pgExtract);
  const untar = spawnSync('tar', ['-xJf', pgArchive, '-C', pgExtract], { stdio: 'inherit' });
  if (untar.status !== 0) throw new Error('Failed to extract PostgreSQL');
  const pgRoot = fs.existsSync(path.join(pgExtract, 'pg', 'bin', 'postgres')) ? path.join(pgExtract, 'pg') : pgExtract;
  if (!fs.existsSync(path.join(pgRoot, 'bin', 'postgres'))) {
    throw new Error('PostgreSQL archive layout is missing bin/postgres');
  }
  // PostgreSQL ships relative symlinks (libicuuc.so.60 -> libicuuc.so.60.2).
  // `cp -a` preserves them; fs.cpSync rewrites them to absolute stage paths.
  const pgTarget = path.join(outDir, 'postgres');
  ensureDir(pgTarget);
  const cp = spawnSync('cp', ['-a', `${pgRoot}/.`, pgTarget], { stdio: 'inherit' });
  if (cp.status !== 0) throw new Error('Failed to copy PostgreSQL runtime');

  const vendorPackage = JSON.parse(fs.readFileSync(path.join(vendor, 'package.json'), 'utf8'));
  const manifest = {
    version: vendorPackage.version,
    platform,
    arch,
    node: { executable: 'node/bin/node' },
    api: { dir: 'api', entry: 'api/dist/index.js' },
    mcp: { dir: 'mcp', entry: 'mcp/dist/index.js' },
    postgres: { binDir: 'postgres/bin', libDir: 'postgres/lib' },
    hashes: {
      node: sha256(path.join(outDir, 'node', 'bin', platform === 'win32' ? 'node.exe' : 'node')),
      api: sha256(path.join(outDir, 'api', 'dist', 'index.js')),
      mcp: sha256(path.join(outDir, 'mcp', 'dist', 'index.js')),
    },
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  fs.rmSync(tempRoot, { recursive: true, force: true });
  console.log(`[kaneo-runtime] staged ${platform}-${arch} at ${path.relative(root, outDir)}`);
};

main().catch((error) => {
  console.error(`[kaneo-runtime] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
