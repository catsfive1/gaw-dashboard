const MOD_KEY = 'gaw_dash_mod_token';
const LEAD_KEY = 'gaw_dash_lead_token';

export const STORAGE_BLOCKED_MESSAGE =
  'Browser storage is blocked or unavailable. Allow localStorage for this site, then try again.';

export function isStorageAvailable(): boolean {
  try {
    const probe = '__gaw_dash_storage_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

// localStorage throws in private mode / blocked storage; treat that as logged-out.
function readStorage(key: string): string | null {
  try {
    const value = localStorage.getItem(key);
    if (value == null) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return localStorage.getItem(key) === value;
  } catch {
    return false;
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors.
  }
}

export function saveTokens(tokens: { mod: string; lead?: string }): boolean {
  const mod = tokens.mod.trim();
  if (!mod) {
    // Never persist a blank mod token; a previous session must not linger.
    clearTokens();
    return false;
  }
  if (!isStorageAvailable()) return false;
  if (!writeStorage(MOD_KEY, mod)) return false;
  const lead = tokens.lead?.trim() ?? '';
  if (lead.length > 0) {
    if (!writeStorage(LEAD_KEY, lead)) return false;
  } else {
    // Re-login without a lead token must drop any leftover lead credential.
    removeStorage(LEAD_KEY);
  }
  return getModToken() === mod;
}

export function clearTokens(): void {
  removeStorage(MOD_KEY);
  removeStorage(LEAD_KEY);
}

export function getModToken(): string | null {
  return readStorage(MOD_KEY);
}

export function getLeadToken(): string | null {
  return readStorage(LEAD_KEY);
}

export function isLead(): boolean {
  return getLeadToken() !== null;
}
