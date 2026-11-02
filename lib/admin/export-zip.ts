import "server-only";
import { crc32, deflateRawSync } from "node:zlib";

// A small, bounded ZIP32 writer: UTF-8 filenames, raw DEFLATE, no filesystem I/O.
// Only server-generated paths reach this function; no imported names become paths.
export const MAX_EXPORT_BYTES = 128 * 1024 * 1024;
export function createExportZip(files: Array<{ name: string; bytes: Buffer }>) {
  if (files.length > 65535 || new Set(files.map(f => f.name)).size !== files.length
    || files.reduce((n, f) => n + f.bytes.length, 0) > MAX_EXPORT_BYTES) throw new Error("Export limit");
  const local: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    if (!/^(?:manifest\.json|groups\/[a-f0-9-]+\.json)$/.test(file.name)) throw new Error("Export path");
    const name = Buffer.from(file.name, "utf8"), bytes = deflateRawSync(file.bytes), crc = crc32(file.bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8); header.writeUInt16LE(33, 12); // 1980-01-01
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(file.bytes.length, 22); header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x800, 8); entry.writeUInt16LE(8, 10); entry.writeUInt16LE(33, 14);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(bytes.length, 20); entry.writeUInt32LE(file.bytes.length, 24);
    entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    local.push(header, name, bytes); directory.push(entry, name);
    offset += header.length + name.length + bytes.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, central, end]);
}
