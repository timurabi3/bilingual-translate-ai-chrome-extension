// Cross-platform Chrome Web Store packager (Windows, macOS, Linux).
// Validates Chrome Web Store manifest/locale/CSP/remote-code requirements, then
// creates dist/bilingual-translate-<version>.zip from dist/chrome/ with forward-slash
// ZIP paths, Unix file permissions, and dotfiles excluded — zero external dependencies.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const EXT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = path.join(EXT_ROOT, "dist", "chrome");

const ALREADY_COMPRESSED = new Set([".gz", ".png", ".jpg", ".jpeg", ".webp", ".zip"]);
const TEXT_CODE_EXTS = new Set([".js", ".mjs", ".html", ".css"]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf) {
  if (typeof zlib.crc32 === "function") {
    return zlib.crc32(buf) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { dosTime, dosDate };
}

function collectFiles(dir, baseDir = dir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue; // mirror `zip -x '.*'`
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, baseDir, results);
    } else if (entry.isFile()) {
      const zipPath = path.relative(baseDir, fullPath).split(path.sep).join("/");
      results.push({ fullPath, zipPath });
    }
  }
  return results;
}

export function validateChromeDist(srcDir = SRC_DIR, expectedVersion = null) {
  const manifestPath = path.join(srcDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json in ${srcDir}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.manifest_version !== 3) {
    throw new Error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
  }
  if (!/^\d+(?:\.\d+){0,3}$/.test(String(manifest.version || ""))) {
    throw new Error(`Invalid manifest version: ${manifest.version}`);
  }
  if (expectedVersion && manifest.version !== expectedVersion) {
    throw new Error(`Manifest version (${manifest.version}) != package.json (${expectedVersion})`);
  }

  const referencedPaths = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    manifest.options_ui?.page,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
  ].filter(Boolean);

  for (const rel of referencedPaths) {
    if (!fs.existsSync(path.join(srcDir, rel))) {
      throw new Error(`Manifest references missing file in bundle: ${rel}`);
    }
  }

  // Validate CWS locale character limits (name <= 75, description <= 132) in every locale.
  const localesDir = path.join(srcDir, "_locales");
  if (manifest.default_locale) {
    const defaultMessages = path.join(localesDir, manifest.default_locale, "messages.json");
    if (!fs.existsSync(defaultMessages)) {
      throw new Error(`Missing default_locale catalog: _locales/${manifest.default_locale}/messages.json`);
    }
  }
  if (fs.existsSync(localesDir)) {
    for (const entry of fs.readdirSync(localesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const messagesFile = path.join(localesDir, entry.name, "messages.json");
      const catalog = JSON.parse(fs.readFileSync(messagesFile, "utf8"));
      const extName = catalog.extName?.message || "";
      const extDescription = catalog.extDescription?.message || "";
      if (!extName || extName.length > 75) {
        throw new Error(`Locale ${entry.name} extName must be 1..75 chars (got ${extName.length})`);
      }
      if (!extDescription || extDescription.length > 132) {
        throw new Error(`Locale ${entry.name} extDescription exceeds 132-char CWS limit (got ${extDescription.length})`);
      }
    }
  }

  // Scan bundled code for CWS MV3 policy blockers (eval, Function(), remote script CDNs, sourcemaps).
  const files = collectFiles(srcDir);
  for (const { fullPath, zipPath } of files) {
    const ext = path.extname(zipPath).toLowerCase();
    if (ext === ".map") {
      throw new Error(`Unexpected sourcemap in Chrome Web Store bundle: ${zipPath}`);
    }
    if (!TEXT_CODE_EXTS.has(ext) || zipPath.endsWith(".wasm.js")) continue;
    const content = fs.readFileSync(fullPath, "utf8");
    if (/\beval\s*\(|\bFunction\s*\(/.test(content)) {
      throw new Error(`Disallowed eval/Function() detected in ${zipPath}`);
    }
    if (/(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)/i.test(content)) {
      throw new Error(`Remote CDN reference detected in ${zipPath}`);
    }
  }

  return { manifest, fileCount: files.length };
}

export function packageChromeDist(options = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, "package.json"), "utf8"));
  const srcDir = options.srcDir || SRC_DIR;
  const compressionLevel = options.compressionLevel ?? 6;
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Missing build directory ${srcDir}. Run "npm run build:chrome" first.`);
  }

  validateChromeDist(srcDir, pkg.version);

  const outZip = options.outZip || path.join(EXT_ROOT, "dist", `${pkg.name}-${pkg.version}.zip`);
  const files = collectFiles(srcDir).sort((a, b) => a.zipPath.localeCompare(b.zipPath));

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { fullPath, zipPath } of files) {
    const raw = fs.readFileSync(fullPath);
    const stat = fs.statSync(fullPath);
    const { dosTime, dosDate } = toDosTimeDate(stat.mtime);
    const crc = computeCrc32(raw);
    const nameBuf = Buffer.from(zipPath, "utf8");
    const ext = path.extname(zipPath).toLowerCase();

    let method = 0; // STORE
    let payload = raw;
    if (compressionLevel > 0 && !ALREADY_COMPRESSED.has(ext) && raw.length > 0) {
      const deflated = zlib.deflateRawSync(raw, { level: compressionLevel });
      if (deflated.length < raw.length) {
        method = 8; // DEFLATE
        payload = deflated;
      }
    }

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // Unix + 2.0
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file 0644
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outZip, Buffer.concat([...localParts, centralDir, eocd]));
  const sizeMb = (fs.statSync(outZip).size / (1024 * 1024)).toFixed(2);
  const displayZip = path.relative(EXT_ROOT, outZip).split(path.sep).join("/");
  console.log(`Packaged ${files.length} files into ${displayZip} (${sizeMb} MB).`);
  return { outZip, fileCount: files.length };
}

const isDirectCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectCli) {
  packageChromeDist();
}
