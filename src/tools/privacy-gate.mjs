/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Prism Glow · GPL-3.0-only · Modified 2026-12-29. */
/**
 * Codex Prism — Open-Source Privacy, Security & GPL-3.0 Attribution Gate
 * Run via `npm run test:gates` before committing or publishing to GitHub.
 * Licensed under GPL-3.0-only
 */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import os from 'node:os';
import { readSpectrumAsset, spectrumPoster, spectrumVideo, spectrumReading } from '../config/spectrum.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const REQUIRED_LEGAL_FILES = ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'README.md', 'README.zh-CN.md', 'package.json'];
const BINARY_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.mp4', '.webm', '.bin', '.exe']);

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'dist') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

export function runPrivacyAndLicenseGate({ rootDir = REPO_ROOT } = {}) {
  const errors = [];
  const currentUser = os.userInfo().username;

  for (const rel of REQUIRED_LEGAL_FILES) {
    if (!fs.existsSync(path.join(rootDir, rel))) {
      errors.push(`Missing required legal/doc file: ${rel}`);
    }
  }

  // Verify GPL-3.0 + RMvdesi upstream attribution in NOTICE, THIRD_PARTY_NOTICES.md, and prism-dock.js
  for (const rel of ['NOTICE', 'THIRD_PARTY_NOTICES.md', 'src/runtime/prism-dock.js']) {
    const p = path.join(rootDir, rel);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    if (!text.includes('RMvdesi') || !text.includes('obsidian-prism')) {
      errors.push(`Missing upstream attribution (RMvdesi/obsidian-prism) in ${rel}`);
    }
    if (!/GPL-3\.0/i.test(text)) {
      errors.push(`Missing GPL-3.0 license reference in ${rel}`);
    }
  }

  // Allow only reviewed media. The public project includes no payment codes.
  const approved = new Set();
  for (const asset of [spectrumPoster, spectrumVideo, spectrumReading]) {
    if (readSpectrumAsset(asset, rootDir)) approved.add(asset.file);
    else errors.push('Missing or modified wallpaper asset: ' + asset.file);
  }
  for (const [previewFile, expected] of [
    ['docs/preview.png', '72aa7c733784d90d73cf5e8ef8f77411f7d2da28ca26bd76ad03ab94ceb888c3'],
    ['docs/preview-en.png', '45378357f4a7691f5c78b75d496c9d82e9ddc8235f2d2032a52ad3f718fd1001']
  ]) {
    const preview = path.join(rootDir, previewFile);
    if (fs.existsSync(preview) && createHash('sha256').update(fs.readFileSync(preview)).digest('hex') === expected) {
      approved.add(previewFile);
    } else errors.push('Unexpected or missing demo screenshot: ' + previewFile);
  }
  const allFiles = walkFiles(rootDir);
  for (const full of allFiles) {
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    const ext = path.extname(full).toLowerCase();
    if (approved.has(rel)) continue;
    if (/\.(?:jsonl|sqlite\d*|zip|7z|bak|tmp|log|env|vbs)$/i.test(rel) ||
        /(^|\/)(?:source-wallpapers\.local|wallpaper-engine|config|state|ui-update)\.json$/i.test(rel)) {
      errors.push('Private profile or build file: '+rel);
      continue;
    }
    if (BINARY_MEDIA_EXTS.has(ext)) {
      errors.push(`Unexpected binary/media artifact inside repository: ${rel}`);
      continue;
    }
    const content = fs.readFileSync(full, 'utf8');
    if (currentUser && currentUser.length >= 3 && content.includes(currentUser)) {
      errors.push(`Detected local OS username leak in ${rel}`);
    }
    if (/C:\\Users\\[A-Za-z0-9._-]+/i.test(content) || /\/Users\/[A-Za-z0-9._-]+/.test(content)) {
      errors.push(`Detected hardcoded user home path in ${rel}`);
    }
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(content) || /\.(pfx|p12|key|pem)$/i.test(rel)) {
      errors.push('Potential signing secret: ' + rel);
    }
    if (/ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{20,}/.test(content)) {
      errors.push(`Detected secret/token pattern in ${rel}`);
    }
    if (rel !== 'src/tools/privacy-gate.mjs' && /app\.asar/i.test(content) && /write|patch|modify|unlink|rmSync/i.test(content)) {
      errors.push(`Potential official binary modification detected in ${rel}`);
    }
  }

  return { ok: errors.length === 0, checkedFiles: allFiles.length, errors };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) &&
    import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const res = runPrivacyAndLicenseGate();
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}
