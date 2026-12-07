import path from 'node:path';
import fs from 'node:fs';

export const PROJECT_ROOT = process.cwd();
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const DB_PATH = path.join(DATA_DIR, 'pdd-lister.db');
export const PROFILES_DIR = path.join(DATA_DIR, 'profiles');
export const CACHE_IMAGES_DIR = path.join(DATA_DIR, 'cache-images');
export const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
export const SELECTORS_PATH = path.join(DATA_DIR, 'pdd-selectors.json');
export const SAMPLE_MATERIALS_DIR = path.join(PROJECT_ROOT, 'sample-materials');

export function ensureRuntimeDirs(): void {
  for (const dir of [
    DATA_DIR,
    PROFILES_DIR,
    CACHE_IMAGES_DIR,
    SCREENSHOTS_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
