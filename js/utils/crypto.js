// Local cryptography utilities using Web Crypto API (works in browser & Node 20+).
// Used for salted PBKDF2 PIN hashing and backup SHA-256 integrity verification.

const DEFAULT_ITERATIONS = 150_000;
const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 1_000_000;

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure Web Crypto API is unavailable. Open Mizan over HTTPS or localhost.');
  }
  return subtle;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error('Invalid hexadecimal salt or digest.');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function generateSaltHex(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Constant-time string comparison to avoid timing side-channels.
 */
export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Derive a PBKDF2-SHA256 hash for a 4-6 digit PIN.
 */
export async function hashPin(pin, saltHex = generateSaltHex(), iterations = DEFAULT_ITERATIONS) {
  const subtle = getSubtle();
  const safeIter = Number.isInteger(iterations) && iterations >= MIN_ITERATIONS && iterations <= MAX_ITERATIONS
    ? iterations
    : DEFAULT_ITERATIONS;

  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(String(pin)),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations: safeIter,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hash: bytesToHex(new Uint8Array(bits)),
    salt: saltHex,
    iterations: safeIter,
  };
}

export async function verifyPin(pin, storedHash, storedSalt, iterations = DEFAULT_ITERATIONS) {
  if (!storedHash || !storedSalt) return false;
  const derived = await hashPin(pin, storedSalt, iterations);
  return constantTimeEqual(derived.hash, storedHash);
}

export async function sha256Hex(text) {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const digest = await subtle.digest('SHA-256', enc.encode(text));
  return bytesToHex(new Uint8Array(digest));
}
