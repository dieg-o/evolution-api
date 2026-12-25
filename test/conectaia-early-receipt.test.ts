/**
 * conectaia — recibos que llegan antes de guardar el mensaje (TD-EVO-EARLY-RECEIPT-001).
 *
 * Ejecutar: npx tsx test/conectaia-early-receipt.test.ts   (sin red, sin DB).
 */
import assert from 'node:assert/strict';

import { shouldForwardEarlyReceipt } from '../src/utils/conectaia-early-receipt';

const own = { id: '3EB0AAAA', remoteJid: '111222333@lid', fromMe: true };

// Mensaje propio en chat directo: entregado, leído y reproducido se reenvían.
for (const s of ['DELIVERY_ACK', 'READ', 'PLAYED']) assert.equal(shouldForwardEarlyReceipt(own, s), true, s);
assert.equal(shouldForwardEarlyReceipt({ ...own, remoteJid: '56911112222@s.whatsapp.net' }, 'READ'), true);

// Lo que no aporta un tick (o no trae estado) se sigue descartando.
for (const s of ['ERROR', 'PENDING', 'SERVER_ACK', undefined, null]) assert.equal(shouldForwardEarlyReceipt(own, s), false, String(s));

// Entrantes, grupos, estados, difusiones y dispositivos «hosted» de empresas: como siempre.
assert.equal(shouldForwardEarlyReceipt({ ...own, fromMe: false }, 'READ'), false);
for (const jid of ['120363000000000000@g.us', 'status@broadcast', '123@broadcast', '111222333:99@hosted.lid', '', null]) {
  assert.equal(shouldForwardEarlyReceipt({ ...own, remoteJid: jid }, 'READ'), false, String(jid));
}
assert.equal(shouldForwardEarlyReceipt({ ...own, id: '' }, 'READ'), false);
assert.equal(shouldForwardEarlyReceipt(null, 'READ'), false);

console.log('conectaia-early-receipt: OK');
