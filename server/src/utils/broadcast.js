import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { bad } from './http.js';
import { detectImage } from './photo.js';

/** Flyers and short videos shared by the group owner. Files live in uploads/platform/broadcasts (outside every school's folder). */
export const MEDIA_LIMITS = { flyer: 3 * 1024 * 1024, video: 12 * 1024 * 1024, max_video_seconds: 10 };
const root = () => path.join(config.uploadDir, 'platform', 'broadcasts');
const isMp4 = (b) => b.length > 12 && b.subarray(4, 8).toString() === 'ftyp';
const isWebm = (b) => b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;

/** Decides the type from the first bytes (not from what the browser says) and stores the file. */
export function saveBroadcastMedia(kind, buf, seconds) {
  let mime; let ext;
  if (kind === 'flyer') {
    if (buf.length > MEDIA_LIMITS.flyer) throw bad('A flyer image must be 3 MB or smaller');
    const k = detectImage(buf); if (!k) throw bad('A flyer must be a PNG, JPEG or WEBP image'); mime = k.mime; ext = k.ext;
  } else {
    if (buf.length > MEDIA_LIMITS.video) throw bad('A video must be 12 MB or smaller');
    if (isMp4(buf)) { mime = 'video/mp4'; ext = 'mp4'; } else if (isWebm(buf)) { mime = 'video/webm'; ext = 'webm'; } else throw bad('A video must be an MP4 or WEBM file');
    const s = Number(seconds); if (!Number.isFinite(s) || s <= 0) throw bad('The video length could not be read. Try another file.');
    if (s > MEDIA_LIMITS.max_video_seconds + 1) throw bad(`Videos can be at most ${MEDIA_LIMITS.max_video_seconds} seconds (this one is about ${Math.round(s)}).`);
  }
  const rel = `${crypto.randomBytes(8).toString('hex')}.${ext}`;
  fs.mkdirSync(root(), { recursive: true }); fs.writeFileSync(path.join(root(), rel), buf);
  return { rel, mime, seconds: kind === 'video' ? Math.round(Number(seconds)) : null };
}
export function broadcastFile(row) {
  if (!row.media_path) return null;
  const abs = path.resolve(root(), row.media_path);
  return abs.startsWith(path.resolve(root()) + path.sep) && fs.existsSync(abs) ? abs : null;
}
/** SQL (platform database) for broadcasts that are live for a school code `?`. */
export const activeSql = "SELECT b.* FROM broadcasts b WHERE b.status = 'active' AND b.expires_at > datetime('now') AND (b.all_schools = 1 OR EXISTS (SELECT 1 FROM broadcast_schools s WHERE s.broadcast_id = b.id AND s.school_code = ?)) ORDER BY b.priority = 'important' DESC, b.id DESC";
