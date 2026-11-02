import { crc32, inflateRawSync } from "node:zlib";

// Read/check ZIP records independently of the writer, without extracting paths.
export function readExportZip(bytes: Buffer) {
  const end = bytes.length - 22;
  if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50) throw Error("ZIP end");
  const count = bytes.readUInt16LE(end + 10), start = bytes.readUInt32LE(end + 16);
  if (bytes.readUInt32LE(end + 12) !== end - start) throw Error("ZIP directory size");
  const files = new Map<string, Buffer>();
  let at = start;
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw Error("ZIP directory");
    const nameSize = bytes.readUInt16LE(at + 28), name = bytes.subarray(at + 46, at + 46 + nameSize).toString("utf8");
    const local = bytes.readUInt32LE(at + 42), compressedSize = bytes.readUInt32LE(at + 20), size = bytes.readUInt32LE(at + 24);
    if (bytes.readUInt32LE(local) !== 0x04034b50 || bytes.readUInt16LE(local + 8) !== 8) throw Error("ZIP local");
    const dataStart = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = inflateRawSync(bytes.subarray(dataStart, dataStart + compressedSize));
    if (data.length !== size || crc32(data) !== bytes.readUInt32LE(at + 16) || files.has(name)) throw Error("ZIP integrity");
    files.set(name, data); at += 46 + nameSize + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  if (at !== end) throw Error("ZIP count");
  return files;
}
