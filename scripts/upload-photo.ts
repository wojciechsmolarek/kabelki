// Wgrywa jedno zdjęcie JPEG/PNG/WEBP na hosting PHP i wypisuje object_path.
// Użycie:
//   node --env-file=.env.local --import tsx scripts/upload-photo.ts <plik>
import { readFile } from 'node:fs/promises';
import { putHostedPhoto } from '../lib/hosting';

function detectType(buf: Buffer): string | null {
  if (buf.length > 2 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (
    buf.length > 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    throw new Error('Użycie: upload-photo.ts <plik JPEG/PNG/WEBP>');
  }
  const buf = await readFile(file);
  const type = detectType(buf);
  if (!type) {
    throw new Error('Plik nie jest zdjęciem JPEG, PNG ani WEBP.');
  }
  const objectPath = await putHostedPhoto(new Blob([buf], { type }));
  console.log(objectPath);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Wysyłanie nie powiodło się.');
  process.exitCode = 1;
});
