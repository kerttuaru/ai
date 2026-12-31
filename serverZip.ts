import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Standard CRC-32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

const ALLOWED_ROOT_FILES = new Set([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'metadata.json',
  'server.ts',
  'serverZip.ts',
  '.env.example',
  '.gitignore',
  'SETUP_FIRST_TIME.bat',
  'START_OFFLINE.bat',
  'OFFLINE_GUIDE.txt',
]);

function collectDirFiles(rootDir: string, currentDir: string, out: ZipEntry[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example' && entry.name !== '.gitignore') {
      continue;
    }
    const fullPath = path.resolve(currentDir, entry.name);
    if (!fullPath.startsWith(rootDir + path.sep)) continue;

    const lstat = fs.lstatSync(fullPath);
    if (lstat.isSymbolicLink()) continue;

    if (lstat.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'data' || entry.name === '.git') {
        continue;
      }
      collectDirFiles(rootDir, fullPath, out);
    } else if (lstat.isFile()) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
      out.push({
        name: `splitmerge-live/${rel}`,
        data: fs.readFileSync(fullPath),
      });
    }
  }
}

export function buildProjectZipBuffer(projectRoot: string): Buffer {
  const resolvedRoot = path.resolve(projectRoot);
  const files: ZipEntry[] = [];

  // Strict allowlist for root files (never includes .env, secrets, or runtime state)
  for (const fileName of ALLOWED_ROOT_FILES) {
    const fullPath = path.resolve(resolvedRoot, fileName);
    if (!fullPath.startsWith(resolvedRoot + path.sep)) continue;
    if (!fs.existsSync(fullPath)) continue;
    const lstat = fs.lstatSync(fullPath);
    if (lstat.isSymbolicLink() || !lstat.isFile()) continue;
    files.push({
      name: `splitmerge-live/${fileName}`,
      data: fs.readFileSync(fullPath),
    });
  }

  // Include src/ recursively
  const srcDir = path.resolve(resolvedRoot, 'src');
  if (srcDir.startsWith(resolvedRoot + path.sep) && fs.existsSync(srcDir)) {
    collectDirFiles(resolvedRoot, srcDir, files);
  }

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const uncompressed = file.data;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 6 });
    const checksum = crc32(uncompressed);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate method
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5621, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate method
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0x5621, 14); // mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attr
    centralHeader.writeUInt32LE(0, 38); // external attr
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0); // end of central dir signature
  endRecord.writeUInt16LE(0, 4); // disk number
  endRecord.writeUInt16LE(0, 6); // disk start
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralDir, endRecord]);
}
