/**
 * conectaia — suscripción a eventos del webhook (GROUP_UPDATE recibe el GROUPS_UPDATE que Baileys emite al renombrar un
 * grupo). Ejecutar: npx tsx test/webhook-event.test.ts (sin red, sin DB).
 */
import assert from 'node:assert/strict';

import { isWebhookEventSubscribed } from '../src/utils/conectaia-webhook-event';

const conectaia = ['MESSAGES_UPSERT', 'GROUPS_UPSERT', 'GROUP_UPDATE', 'CHATS_UPDATE'];

// El renombre de grupo (groups.update → GROUPS_UPDATE) llega a quien se suscribió a GROUP_UPDATE.
assert.equal(isWebhookEventSubscribed(conectaia, 'GROUPS_UPDATE'), true);
// Sin GROUP_UPDATE en la suscripción, no.
assert.equal(isWebhookEventSubscribed(['MESSAGES_UPSERT'], 'GROUPS_UPDATE'), false);
// El resto, exactamente como antes.
assert.equal(isWebhookEventSubscribed(conectaia, 'MESSAGES_UPSERT'), true);
assert.equal(isWebhookEventSubscribed(conectaia, 'PRESENCE_UPDATE'), false);
assert.equal(isWebhookEventSubscribed(conectaia, 'GROUP_PARTICIPANTS_UPDATE'), false);
assert.equal(isWebhookEventSubscribed(undefined, 'MESSAGES_UPSERT'), false);
assert.equal(isWebhookEventSubscribed(null, 'GROUPS_UPDATE'), false);

console.log('webhook-event: ok');
