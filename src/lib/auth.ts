const MOD_KEY = 'gaw_dash_mod_token';
const LEAD_KEY = 'gaw_dash_lead_token';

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

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore quota / security errors; the next read will look logged-out.
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors.
  }
}

export function saveTokens(tokens: { mod: string; lead?: string }): void {
  const mod = tokens.mod.trim();
  if (!mod) {
    // Never persist a blank mod token; a previous session must not linger.
    clearTokens();
    return;
  }
  writeStorage(MOD_KEY, mod);
  const lead = tokens.lead?.trim() ?? '';
  if (lead.length > 0) {
    writeStorage(LEAD_KEY, lead);
  } else {
    // Re-login without a lead token must drop any leftover lead credential.
    removeStorage(LEAD_KEY);
  }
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
