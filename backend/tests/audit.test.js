/**
 * Tests for the audit trail's integrity seal: new events are written with the keyed HMAC chain (version 2), the chain
 * verifies as intact, and — crucially — verification fails under the wrong key, which proves the chain is sealed by a
 * secret held outside the database rather than by an unkeyed hash anyone could recompute.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect } from 'vitest';
import { audit, verifyChain } from '../src/services/audit.service.js';
import { env } from '../src/config/env.js';

describe('audit trail integrity (keyed HMAC chain)', () => {
  it('writes new events as version 2 with a 64-character keyed hash', async () => {
    const event = await audit({ action: 'test.audit_probe', outcome: 'success' });
    expect(event.hashVersion).toBe(2);
    expect(event.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('verifies the chain as intact', async () => {
    await audit({ action: 'test.audit_probe', outcome: 'success' });
    const result = await verifyChain();
    expect(result.valid).toBe(true);
    expect(result.checked).toBeGreaterThan(0);
  });

  it('reports the chain as broken under the wrong key, so the key truly seals it', async () => {
    await audit({ action: 'test.audit_probe', outcome: 'success' });
    const realKey = env.AUDIT_HMAC_SECRET;
    env.AUDIT_HMAC_SECRET = 'a-different-secret-that-must-never-verify-000000000000000000';
    try {
      const result = await verifyChain();
      expect(result.valid).toBe(false);
      expect(Number(result.brokenAtSeq)).toBeGreaterThan(0);
    } finally {
      env.AUDIT_HMAC_SECRET = realKey;
    }
  });
});
