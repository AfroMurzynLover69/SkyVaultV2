(function () {
  'use strict';

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const BLOB_MAGIC = 'SKYVAULT-AESGCM-v1\n';
  const HKDF_SALT = 'SkyVault HKDF v1';
  const SETTINGS_AAD = 'SkyVault Settings v1';
  const ARGON2_OUT_BYTES = 32;
  const ARGON2_MEM_BYTES = 256 * 1024 * 1024;

  // Names used by older builds. They are removed on load so the master key
  // never stays in sessionStorage.
  const MASTER_KEY_STORAGE = 'skyvaultMasterKey';
  const EMAIL_STORAGE = 'skyvaultEmail';

  let masterKeyMemory = null;
  let emailMemory = '';

  try {
    sessionStorage.removeItem(MASTER_KEY_STORAGE);
    sessionStorage.removeItem(EMAIL_STORAGE);
  } catch (error) {
    // Storage can be blocked; the key is memory-only either way.
  }

  function toBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function fromBase64(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function toHex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function concat(parts) {
    let total = 0;
    for (const part of parts) {
      total += part.length;
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }

  function startsWith(bytes, prefix) {
    if (bytes.length < prefix.length) {
      return false;
    }
    for (let i = 0; i < prefix.length; i += 1) {
      if (bytes[i] !== prefix[i]) {
        return false;
      }
    }
    return true;
  }

  async function ensureSodium() {
    if (!window.sodium) {
      throw new Error('The cryptography library was not loaded.');
    }
    await window.sodium.ready;
    return window.sodium;
  }

  function requireWebCrypto() {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('This browser blocked Web Crypto. Open SkyVault over HTTPS on port 8443.');
    }
  }

  async function hkdf(seed, info) {
    requireWebCrypto();
    const key = await crypto.subtle.importKey('raw', seed, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(HKDF_SALT),
      info: encoder.encode(info)
    }, key, 256);
    return new Uint8Array(bits);
  }

  async function deriveKeys(password, salt) {
    const sodium = await ensureSodium();
    const seed = sodium.crypto_pwhash(
      ARGON2_OUT_BYTES,
      password,
      salt,
      sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
      ARGON2_MEM_BYTES,
      sodium.crypto_pwhash_ALG_ARGON2ID13
    );

    return {
      authVerifier: await hkdf(seed, 'SkyVault AuthVerifier v1'),
      kek: await hkdf(seed, 'SkyVault MasterKey KEK v1')
    };
  }

  async function deriveRecoveryVerifier(masterKey) {
    return hkdf(masterKey, 'SkyVault Recovery Verifier v1');
  }

  async function wrapMasterKey(kek, masterKey) {
    requireWebCrypto();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', kek, 'AES-GCM', false, ['encrypt']);
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv }, key, masterKey));
    return { ciphertext: ciphertext, iv: iv };
  }

  async function unwrapMasterKey(kek, ciphertext, iv) {
    requireWebCrypto();
    const key = await crypto.subtle.importKey('raw', kek, 'AES-GCM', false, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv }, key, ciphertext);
    return new Uint8Array(plaintext);
  }

  function storeMasterKey(email, masterKey) {
    masterKeyMemory = new Uint8Array(masterKey);
    emailMemory = email;
  }

  function loadMasterKey() {
    return masterKeyMemory;
  }

  function storedEmail() {
    return emailMemory;
  }

  function clearMasterKey() {
    if (masterKeyMemory) {
      masterKeyMemory.fill(0);
      masterKeyMemory = null;
    }
    emailMemory = '';
  }

  async function vaultKey(usages) {
    requireWebCrypto();
    const masterKey = loadMasterKey();
    if (!masterKey) {
      throw new Error('No key in this session. Sign in again.');
    }
    return crypto.subtle.importKey('raw', masterKey, 'AES-GCM', false, usages);
  }

  async function encryptBlob(arrayBuffer) {
    const key = await vaultKey(['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv }, key, arrayBuffer));
    const header = encoder.encode(BLOB_MAGIC);
    return new Blob([concat([header, iv, ciphertext])], { type: 'application/octet-stream' });
  }

  async function decryptBlob(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const header = encoder.encode(BLOB_MAGIC);
    const key = await vaultKey(['decrypt']);

    if (startsWith(bytes, header)) {
      const iv = bytes.slice(header.length, header.length + 12);
      const ciphertext = bytes.slice(header.length + 12);
      return new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv }, key, ciphertext));
    }

    const iv = bytes.slice(0, 12);
    const ciphertext = bytes.slice(12);
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv }, key, ciphertext));
  }

  async function encryptPath(path) {
    const key = await vaultKey(['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv }, key, encoder.encode(path)));

    return {
      encryptedVirtualPath: toBase64(ciphertext),
      virtualPathIv: toBase64(iv),
      pathHash: await pathHash(path)
    };
  }

  async function decryptPath(encryptedVirtualPath, iv) {
    const key = await vaultKey(['decrypt']);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(iv) },
      key,
      fromBase64(encryptedVirtualPath));
    return decoder.decode(plaintext);
  }

  async function pathHash(path) {
    requireWebCrypto();
    const masterKey = loadMasterKey();
    if (!masterKey) {
      throw new Error('No key in this session. Sign in again.');
    }
    const key = await crypto.subtle.importKey(
      'raw', masterKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = new Uint8Array(await crypto.subtle.sign(
      'HMAC', key, encoder.encode('SkyVault path v1:' + path)));
    return toHex(signature);
  }

  async function settingsKey(usages) {
    requireWebCrypto();
    const masterKey = loadMasterKey();
    if (!masterKey) {
      throw new Error('No key in this session. Sign in again.');
    }
    const derived = await hkdf(masterKey, 'SkyVault Settings Key v1');
    return crypto.subtle.importKey('raw', derived, 'AES-GCM', false, usages);
  }

  async function encryptSettings(settings) {
    const key = await settingsKey(['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = encoder.encode(JSON.stringify(settings));
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv, additionalData: encoder.encode(SETTINGS_AAD) },
      key,
      plaintext));
    return {
      encryptedSettings: toBase64(ciphertext),
      settingsIv: toBase64(iv)
    };
  }

  async function decryptSettings(encryptedSettings, settingsIv) {
    const key = await settingsKey(['decrypt']);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(settingsIv), additionalData: encoder.encode(SETTINGS_AAD) },
      key,
      fromBase64(encryptedSettings));
    return JSON.parse(decoder.decode(plaintext));
  }

  function recoverySheet(email, masterKey) {
    const text = [
      'SkyVault Recovery card',
      'Email: ' + email,
      'Master key (base64): ' + toBase64(masterKey),
      'Created: ' + new Date().toISOString(),
      '',
      'Keep this file offline. Anyone with this key can decrypt your drive.',
      'SkyVault cannot recover it if it is lost.'
    ].join('\n');
    return new Blob([text], { type: 'text/plain;charset=utf-8' });
  }

  window.SkyVaultCrypto = {
    ensureSodium: ensureSodium,
    deriveKeys: deriveKeys,
    deriveRecoveryVerifier: deriveRecoveryVerifier,
    wrapMasterKey: wrapMasterKey,
    unwrapMasterKey: unwrapMasterKey,
    storeMasterKey: storeMasterKey,
    loadMasterKey: loadMasterKey,
    storedEmail: storedEmail,
    clearMasterKey: clearMasterKey,
    encryptBlob: encryptBlob,
    decryptBlob: decryptBlob,
    encryptPath: encryptPath,
    decryptPath: decryptPath,
    pathHash: pathHash,
    encryptSettings: encryptSettings,
    decryptSettings: decryptSettings,
    recoverySheet: recoverySheet,
    toBase64: toBase64,
    fromBase64: fromBase64
  };
})();
