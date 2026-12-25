import path from 'node:path';
import { config } from '../config.js';
import { currentTenant } from '../db/index.js';

/** Upload / backup folders are per school: the default school keeps the original locations, every other school gets its own sub-folder. */
export function uploadRootOf(t) { return t.code === config.defaultSchoolCode ? config.uploadDir : path.join(config.uploadDir, 'schools', t.code); }
export function uploadRoot() { return uploadRootOf(currentTenant()); }
export function backupRoot() {
  const t = currentTenant();
  return t.code === config.defaultSchoolCode ? config.backupDir : path.join(config.backupDir, t.code);
}
