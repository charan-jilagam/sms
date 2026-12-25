import { Router } from 'express';
import fs from 'node:fs';
import { ah, notFound } from '../utils/http.js';
import { authenticate } from '../middleware/auth.js';
import { platform } from '../db/tenants.js';
import { activeSql, broadcastFile } from '../utils/broadcast.js';

/** What the group owner has shared with this school right now (every signed-in person sees it). */
const r = Router();
r.use(authenticate);
const view = (x) => ({ id: x.id, kind: x.kind, title: x.title, body: x.body, priority: x.priority, has_media: !!x.media_path, media_mime: x.media_mime, media_seconds: x.media_seconds, created_at: x.created_at, expires_at: x.expires_at });
r.get('/active', ah((req, res) => res.json({ rows: platform().prepare(activeSql).all(req.school).map(view) })));
r.get('/:id/media', ah((req, res) => {
  const x = platform().prepare(activeSql.replace('WHERE b.status', 'WHERE b.id = ? AND b.status')).get(Number(req.params.id), req.school);
  const f = x && broadcastFile(x); if (!f) throw notFound('This announcement is no longer available');
  res.setHeader('Content-Type', x.media_mime); res.setHeader('Cache-Control', 'private, max-age=300'); res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(f).pipe(res);
}));
export default r;
