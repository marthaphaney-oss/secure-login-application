// pgp.js — PGP (OpenPGP) helpers, compatible with Kleopatra / GnuPG.
//
// How it fits together:
//   * Someone generates a key pair in Kleopatra (public key + private key).
//   * They upload ONLY the public key here. Anyone can use a public key to
//     lock (encrypt) a file for them.
//   * Only the matching private key, which never leaves their computer, can
//     unlock (decrypt) it. So an encrypted backup is useless to anyone else.
import * as openpgp from "openpgp";
import { HttpError } from "./http.js";

// Read an uploaded key and make sure it is safe and usable. Returns details to store.
export async function parsePublicKey(armored) {
  if (typeof armored !== "string" || armored.length < 50 || armored.length > 200_000)
    throw new HttpError(400, "Paste the armored public key (starts with -----BEGIN PGP PUBLIC KEY BLOCK-----)");
  if (/PRIVATE KEY BLOCK/.test(armored))
    throw new HttpError(400, "That is a PRIVATE key. Never upload it. Export the PUBLIC key instead.");

  let key;
  try {
    key = await openpgp.readKey({ armoredKey: armored.trim() });
  } catch {
    throw new HttpError(400, "That is not a valid PGP public key");
  }
  if (key.isPrivate()) throw new HttpError(400, "That is a PRIVATE key. Never upload it.");

  // Must be able to encrypt, otherwise it is useless for protecting backups
  try {
    await key.getEncryptionKey();
  } catch {
    throw new HttpError(400, "This key cannot be used for encryption (expired, revoked or signing-only)");
  }

  return {
    fingerprint: key.getFingerprint().toUpperCase(),
    identities: key.getUserIDs().join("\n"),
    // Re-armor from the parsed key: stores a clean copy, not whatever was pasted
    armored: key.armor(),
  };
}

// Encrypt text so only the owner of the matching private key can read it.
export async function encryptFor(armoredPublicKey, text) {
  const publicKey = await openpgp.readKey({ armoredKey: armoredPublicKey });
  return openpgp.encrypt({
    message: await openpgp.createMessage({ text }),
    encryptionKeys: publicKey,
  });
}
