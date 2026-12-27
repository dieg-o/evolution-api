/**
 * conectaia (TD-EVO-HISTORY-REVOKE-001) — Ejecutar: npx tsx test/conectaia-history-revoke.test.ts
 */
import assert from 'node:assert/strict';

import { withRevokedHistoryContent } from '../src/utils/conectaia-history-revoke';

const out = withRevokedHistoryContent({ key: { id: 'A' }, message: null, messageStubType: 1 });
assert.deepEqual(out.message, { protocolMessage: { type: 0, key: { id: 'A' } } });
const text = { key: { id: 'B' }, message: { conversation: 'hola' }, messageStubType: 1 };
assert.equal(withRevokedHistoryContent(text), text);
const other = { key: { id: 'C' }, message: null, messageStubType: 40 };
assert.equal(withRevokedHistoryContent(other), other);
const noStub = { key: { id: 'D' }, message: null };
assert.equal(withRevokedHistoryContent(noStub), noStub);
console.log('ok  - sólo un eliminado sin contenido se marca como tal');
