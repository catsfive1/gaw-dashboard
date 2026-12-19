import { describe, expect, it } from 'vitest';
import {
  clearTokens,
  getLeadToken,
  getModToken,
  isLead,
  saveTokens,
} from '../src/lib/auth';

describe('auth token store', () => {
  it('saves trimmed tokens and reports lead access', () => {
    saveTokens({ mod: '  mod-secret  ', lead: ' lead-secret ' });
    expect(getModToken()).toBe('mod-secret');
    expect(getLeadToken()).toBe('lead-secret');
    expect(isLead()).toBe(true);
  });

  it('clears a leftover lead token when re-saving without lead', () => {
    saveTokens({ mod: 'mod-a', lead: 'lead-a' });
    saveTokens({ mod: 'mod-b' });
    expect(getModToken()).toBe('mod-b');
    expect(getLeadToken()).toBeNull();
    expect(isLead()).toBe(false);
  });

  it('treats blank tokens as logged out', () => {
    localStorage.setItem('gaw_dash_mod_token', '   ');
    localStorage.setItem('gaw_dash_lead_token', '');
    expect(getModToken()).toBeNull();
    expect(getLeadToken()).toBeNull();
    expect(isLead()).toBe(false);
  });

  it('does not persist an empty mod token', () => {
    saveTokens({ mod: 'keep-me', lead: 'lead' });
    saveTokens({ mod: '   ' });
    expect(getModToken()).toBeNull();
    expect(getLeadToken()).toBeNull();
  });

  it('clearTokens removes both keys', () => {
    saveTokens({ mod: 'm', lead: 'l' });
    clearTokens();
    expect(getModToken()).toBeNull();
    expect(getLeadToken()).toBeNull();
  });

  it('survives localStorage throwing', () => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error('blocked');
    };
    try {
      expect(getModToken()).toBeNull();
      expect(isLead()).toBe(false);
    } finally {
      Storage.prototype.getItem = original;
    }
  });

  it('returns false when storage writes throw', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
    try {
      expect(saveTokens({ mod: 'tok' })).toBe(false);
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});
