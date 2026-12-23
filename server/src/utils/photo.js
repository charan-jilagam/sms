import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { bad } from './http.js';

/**
 * Student photos live in uploads/student-photos/<studentId>-<random>.<ext>.
 * The type is decided from the file's first bytes, never from the browser-supplied MIME type.
 */
const SIGNATURES = [
  { ext: 'jpg', mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
];

export const detectImage = (buf) => SIGNATURES.find((s) => s.test(buf)) || null;

/** Absolute path for a stored relative path, or null when it would escape the upload folder. */
export function photoAbs(rel) {
  if (!rel) return null;
  const root = path.resolve(config.uploadDir);
  const abs = path.resolve(root, rel);
  return abs.startsWith(root + path.sep) ? abs : null;
}

export function savePhoto(studentId, buf) {
  const kind = detectImage(buf);
  if (!kind) throw bad('Photo must be a JPEG, PNG or WEBP image');
  const rel = `student-photos/${studentId}-${crypto.randomBytes(8).toString('hex')}.${kind.ext}`;
  const abs = photoAbs(rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf);
  return rel;
}

export function removePhoto(rel) {
  const abs = photoAbs(rel);
  if (abs) fs.rmSync(abs, { force: true });
}

/** data: URL for embedding in a printable ID card (the browser can't send the auth header from an <img>). */
export function photoDataUrl(rel) {
  const abs = photoAbs(rel);
  if (!abs || !fs.existsSync(abs)) return null;
  const buf = fs.readFileSync(abs);
  const kind = detectImage(buf);
  return kind ? `data:${kind.mime};base64,${buf.toString('base64')}` : null;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

/** multer wrapper that turns upload errors into the app's normal 400 responses. */
export function photoField(req, res, next) {
  upload.single('photo')(req, res, (err) => {
    if (!err) return next();
    return next(bad(err.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 2 MB or smaller' : 'Could not read the photo upload'));
  });
}
