import crypto from 'crypto';

// Ephemeral fallback key in memory if APP_ENCRYPTION_KEY is not configured in Secrets.
let runtimeFallbackKey: Buffer | null = null;

function getEncryptionKey(): { key: Buffer; isPersistentKey: boolean } {
  const configured = process.env.APP_ENCRYPTION_KEY?.trim();
  if (configured && configured.length >= 16) {
    return {
      key: crypto.createHash('sha256').update(configured).digest(),
      isPersistentKey: true,
    };
  }
  if (!runtimeFallbackKey) {
    runtimeFallbackKey = crypto.randomBytes(32);
  }
  return { key: runtimeFallbackKey, isPersistentKey: false };
}

export function isEncryptionKeyConfigured(): boolean {
  const configured = process.env.APP_ENCRYPTION_KEY?.trim();
  return Boolean(configured && configured.length >= 16);
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const { key } = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  if (!payload || !payload.includes(':')) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  try {
    const { key } = getEncryptionKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(value: string): string {
  if (!value) return '';
  if (value.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(12, value.length - 4))}${value.slice(-4)}`;
}

export function hashSecretPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecretPin(pin: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(pin, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}
