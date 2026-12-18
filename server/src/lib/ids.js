import crypto from 'node:crypto';

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // no look-alikes (l, o, 0, 1)

export function randomSlug(length = 12) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

/** Standard Webhooks style signing secret: whsec_<base64 of 24 random bytes> */
export function newSigningSecret() {
  return `whsec_${crypto.randomBytes(24).toString('base64')}`;
}
