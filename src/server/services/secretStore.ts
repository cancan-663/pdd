import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, ensureRuntimeDirs } from '../paths.js';

const KEY_FILE = path.join(DATA_DIR, '.master.key');
const CIPHER_PREFIX = 'enc:v1:';

let cachedKey: Buffer | null = null;

function getOrCreateMasterKey(): Buffer {
  if (cachedKey) return cachedKey;
  ensureRuntimeDirs();

  let rawSeed: Buffer;
  if (fs.existsSync(KEY_FILE)) {
    rawSeed = fs.readFileSync(KEY_FILE);
  } else {
    rawSeed = crypto.randomBytes(32);
    try {
      fs.writeFileSync(KEY_FILE, rawSeed, { mode: 0o600 });
    } catch {
      fs.writeFileSync(KEY_FILE, rawSeed);
    }
  }

  // 结合本机用户标识派生 AES-256 密钥，防止数据库文件被直接拷贝明文读取
  const hostSalt = `${os.hostname()}|${os.userInfo().username}|pdd-case-plugin-v2`;
  cachedKey = crypto.scryptSync(rawSeed, hostSalt, 32);
  return cachedKey;
}

export function encryptSecret(plainText: string): string {
  const trimmed = plainText.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith(CIPHER_PREFIX)) return trimmed;

  const key = getOrCreateMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(trimmed, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${CIPHER_PREFIX}${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) return '';
  if (!stored.startsWith(CIPHER_PREFIX)) return stored;

  try {
    const payload = stored.slice(CIPHER_PREFIX.length);
    const [ivB64, tagB64, dataB64] = payload.split('.');
    if (!ivB64 || !tagB64 || !dataB64) return '';
    const key = getOrCreateMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plainOrEncrypted: string | null | undefined): string {
  const raw = decryptSecret(plainOrEncrypted);
  if (!raw) return '';
  if (raw.length <= 6) return `${raw.slice(0, 1)}***${raw.slice(-1)}`;
  if (raw.length <= 12) return `${raw.slice(0, 2)}****${raw.slice(-2)}`;
  return `${raw.slice(0, 4)}****${raw.slice(-4)}`;
}

export function redactTextSecrets(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join(maskSecret(s));
    }
  }
  return out;
}
