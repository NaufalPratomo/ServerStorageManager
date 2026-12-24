import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const DIST_ROOT = path.join(ROOT_DIR, 'dist-portable');
const STAGE_DIR = path.join(DIST_ROOT, 'ServerStorageManager');
const TEMPLATES_DIR = path.join(SCRIPT_DIR, 'templates');

const CRLF_EXTENSIONS = new Set(['.bat', '.vbs', '.txt']);
const AUDIT_EXTENSIONS = new Set(['.html', '.css', '.js']);

const FORBIDDEN_CDN_DOMAINS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdnjs.cloudflare.com',
  'esm.sh',
];

function runNpm(args, cwd) {
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    execFileSync(comspec, ['/d', '/c', 'npm', ...args], {
      cwd,
      stdio: 'inherit',
    });
    return;
  }
  execFileSync('npm', args, {
    cwd,
    stdio: 'inherit',
  });
}

function toCrlf(text) {
  const normalized = text.replace(/\r?\n/g, '\r\n');
  return normalized.endsWith('\r\n') ? normalized : `${normalized}\r\n`;
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function collectFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function getFolderStats(dir) {
  let fileCount = 0;
  let totalBytes = 0;
  for (const filePath of collectFiles(dir)) {
    fileCount += 1;
    totalBytes += fs.statSync(filePath).size;
  }
  return { fileCount, totalBytes };
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function auditOfflinePublic(publicDir) {
  const files = collectFiles(publicDir).filter((filePath) =>
    AUDIT_EXTENSIONS.has(path.extname(filePath).toLowerCase()),
  );

  if (files.length === 0) {
    throw new Error(`No .html/.css/.js files found in ${publicDir}`);
  }

  const violations = [];
  const notes = [];

  const externalLinkRe = /<link\b[^>]*\bhref\s*=\s*["']?\s*(?:https?:)?\/\/[^\s"'<>]+/gi;
  const externalScriptRe = /<script\b[^>]*\bsrc\s*=\s*["']?\s*(?:https?:)?\/\/[^\s"'<>]+/gi;
  const externalImgRe = /<img\b[^>]*\bsrc\s*=\s*["']?\s*(?:https?:)?\/\/[^\s"'<>]+/gi;
  const inlineStyleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  const externalImportRe = /@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:)?\/\/[^\s"')]+/gi;
  const externalCssUrlRe = /url\s*\(\s*["']?\s*(?:https?:)?\/\/[^\s"')]+/gi;
  const anyHttpUrlRe = /https?:\/\/[^\s"'`<>)]+/gi;

  for (const filePath of files) {
    const rel = path.relative(STAGE_DIR, filePath).replace(/\\/g, '/');
    const ext = path.extname(filePath).toLowerCase();
    const raw = fs.readFileSync(filePath, 'utf8');
    const lowerRaw = raw.toLowerCase();

    for (const domain of FORBIDDEN_CDN_DOMAINS) {
      if (lowerRaw.includes(domain)) {
        violations.push({ file: rel, reason: `forbidden CDN domain (${domain})`, match: domain });
      }
    }

    for (const re of [externalLinkRe, externalScriptRe]) {
      for (const match of raw.matchAll(re)) {
        violations.push({ file: rel, reason: 'external HTML resource', match: match[0] });
      }
    }

    if (ext === '.html') {
      for (const match of raw.matchAll(externalImgRe)) {
        violations.push({ file: rel, reason: 'external HTML image', match: match[0] });
      }
      for (const styleMatch of raw.matchAll(inlineStyleRe)) {
        const cleanedStyle = stripCssComments(styleMatch[1] || '');
        for (const match of cleanedStyle.matchAll(externalImportRe)) {
          violations.push({ file: rel, reason: 'external @import URL in inline <style>', match: match[0] });
        }
        for (const match of cleanedStyle.matchAll(externalCssUrlRe)) {
          violations.push({ file: rel, reason: 'external CSS url() in inline <style>', match: match[0] });
        }
        for (const match of cleanedStyle.matchAll(anyHttpUrlRe)) {
          const url = match[0];
          if (!/^http:\/\/www\.w3\.org\//i.test(url)) {
            violations.push({ file: rel, reason: 'unexpected external URL in inline <style>', match: url });
          }
        }
      }
    }

    const cssCleaned = ext === '.css' ? stripCssComments(raw) : raw;
    if (ext === '.css') {
      const hasTailwindLicense = /\/\*![\s\S]*?https:\/\/tailwindcss\.com[\s\S]*?\*\//i.test(raw);
      if (hasTailwindLicense && !/https:\/\/tailwindcss\.com/i.test(cssCleaned)) {
        notes.push(`Ignored Tailwind license comment (https://tailwindcss.com) in ${rel}`);
      }
    }

    if (ext === '.css' || ext === '.html') {
      for (const match of cssCleaned.matchAll(externalImportRe)) {
        violations.push({ file: rel, reason: 'external @import URL', match: match[0] });
      }
    }

    if (ext === '.css') {
      for (const match of cssCleaned.matchAll(externalCssUrlRe)) {
        violations.push({ file: rel, reason: 'external CSS url()', match: match[0] });
      }
      for (const match of cssCleaned.matchAll(anyHttpUrlRe)) {
        const url = match[0];
        if (!/^http:\/\/www\.w3\.org\//i.test(url)) {
          violations.push({ file: rel, reason: 'unexpected external URL in CSS', match: url });
        }
      }
    }
  }

  for (const note of notes) {
    console.log(`  [note] ${note}`);
  }

  if (violations.length > 0) {
    console.error('\n[OFFLINE AUDIT FAILED] External references detected in public/:');
    for (const v of violations) {
      console.error(`  - ${v.file}: ${v.reason} -> ${v.match}`);
    }
    throw new Error(`Offline audit failed with ${violations.length} violation(s).`);
  }

  return files.length;
}

function checkNativeAddons(nodeModulesDir) {
  const addons = collectFiles(nodeModulesDir).filter(
    (filePath) => path.extname(filePath).toLowerCase() === '.node',
  );
  if (addons.length > 0) {
    console.error('\n[NATIVE ADDON CHECK FAILED] Found compiled .node addon(s):');
    for (const addon of addons) {
      console.error(`  - ${path.relative(STAGE_DIR, addon)}`);
    }
    throw new Error(`Expected zero native addons, found ${addons.length}.`);
  }
}

function copyTemplates(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Templates directory not found: ${srcDir}`);
  }
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    const ext = path.extname(entry.name).toLowerCase();
    if (CRLF_EXTENSIONS.has(ext)) {
      const content = fs.readFileSync(srcPath, 'utf8');
      fs.writeFileSync(destPath, toCrlf(content), 'utf8');
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function main() {
  console.log('=== Packaging Server Storage Manager (Windows Portable) ===');

  console.log('\n[1/7] Building web frontend (npm --prefix web run build)...');
  runNpm(['--prefix', 'web', 'run', 'build'], ROOT_DIR);

  const webDistDir = path.join(ROOT_DIR, 'web', 'dist');
  if (!fs.existsSync(path.join(webDistDir, 'index.html'))) {
    throw new Error(`Built frontend not found at ${webDistDir}`);
  }

  console.log('\n[2/7] Preparing dist-portable/ServerStorageManager/...');
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(STAGE_DIR, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, 'server'), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, 'data'), { recursive: true });

  console.log(`\n[3/7] Bundling Node.js runtime (${process.version}) from ${process.execPath}...`);
  const runtimeTarget = path.join(
    STAGE_DIR,
    'runtime',
    process.platform === 'win32' ? 'node.exe' : path.basename(process.execPath),
  );
  fs.copyFileSync(process.execPath, runtimeTarget);

  console.log('\n[4/7] Copying server source and installing production dependencies...');
  fs.cpSync(path.join(ROOT_DIR, 'server', 'src'), path.join(STAGE_DIR, 'server', 'src'), {
    recursive: true,
  });
  fs.copyFileSync(path.join(ROOT_DIR, 'package.json'), path.join(STAGE_DIR, 'package.json'));
  const lockfilePath = path.join(ROOT_DIR, 'package-lock.json');
  if (!fs.existsSync(lockfilePath)) {
    throw new Error('Root package-lock.json is required for reproducible portable builds.');
  }
  fs.copyFileSync(lockfilePath, path.join(STAGE_DIR, 'package-lock.json'));

  runNpm(['ci', '--omit=dev', '--prefer-offline', '--no-audit', '--no-fund'], STAGE_DIR);
  const nodeModulesDir = path.join(STAGE_DIR, 'node_modules');
  if (!fs.existsSync(nodeModulesDir)) {
    throw new Error('Production node_modules directory was not created.');
  }
  checkNativeAddons(nodeModulesDir);

  console.log('\n[5/7] Copying web/dist -> public/, config.json, and Windows scripts...');
  const publicDir = path.join(STAGE_DIR, 'public');
  fs.cpSync(webDistDir, publicDir, { recursive: true });

  const configPath = path.join(ROOT_DIR, 'config.json');
  const configData = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (configData.port === undefined) {
    configData.port = 3000;
  } else if (!Number.isInteger(configData.port) || configData.port < 1 || configData.port > 65535) {
    throw new Error(`Invalid port in config.json: ${configData.port} (must be integer 1..65535)`);
  }
  fs.writeFileSync(
    path.join(STAGE_DIR, 'config.json'),
    `${JSON.stringify(configData, null, 2)}\n`,
    'utf8',
  );

  copyTemplates(TEMPLATES_DIR, STAGE_DIR);

  console.log('\n[6/7] Running offline asset audit on public/...');
  const auditedCount = auditOfflinePublic(publicDir);
  console.log(`  [OK] Audited ${auditedCount} asset file(s): 0 external CDN/resource URLs found.`);

  console.log('\n[7/7] Package summary');
  const stats = getFolderStats(STAGE_DIR);
  console.log(`  Output     : ${STAGE_DIR}`);
  console.log(`  Node       : ${process.version} (${process.arch})`);
  console.log(`  Port       : ${configData.port}`);
  console.log(`  Files      : ${stats.fileCount}`);
  console.log(`  Total size : ${formatBytes(stats.totalBytes)} (${stats.totalBytes} bytes)`);
  console.log('\nDONE: Portable package is ready.');
}

main();
