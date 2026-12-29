/**
 * conectaia — keys de «leído» que ConectaIA manda a WhatsApp (TD-INBOX-GROUP-READ-OUT-001).
 *
 * Ejecutar: npx tsx test/conectaia-read-keys.test.ts   (sin red, sin DB).
 */
import assert from 'node:assert/strict';

import { readReceiptKeys } from '../src/utils/conectaia-read-keys';

const G = '120363000000000000@g.us';

// Grupo: cada mensaje conserva a su autor (@lid o teléfono). Sin esto WhatsApp no marca el grupo como leído.
assert.deepEqual(
  readReceiptKeys([
    { remoteJid: G, fromMe: false, id: 'A1', participant: '111@lid' },
    { remoteJid: G, fromMe: false, id: 'A2', participant: '56911112222@s.whatsapp.net' },
  ]),
  [
    { remoteJid: G, fromMe: false, id: 'A1', participant: '111@lid' },
    { remoteJid: G, fromMe: false, id: 'A2', participant: '56911112222@s.whatsapp.net' },
  ],
);

// Grupo sin autor (así llama Chatwoot): sale igual que antes, sin una propiedad `participant` vacía.
assert.deepEqual(readReceiptKeys([{ remoteJid: G, fromMe: false, id: 'B1' }]), [{ remoteJid: G, fromMe: false, id: 'B1' }]);
assert.deepEqual(readReceiptKeys([{ remoteJid: G, fromMe: false, id: 'B2', participant: '' }]), [
  { remoteJid: G, fromMe: false, id: 'B2' },
]);

// Chat individual: exactamente la misma key de antes; un `participant` ahí no se manda.
assert.deepEqual(
  readReceiptKeys([{ remoteJid: '56911112222@s.whatsapp.net', fromMe: false, id: 'C1', participant: '111@lid' }]),
  [{ remoteJid: '56911112222@s.whatsapp.net', fromMe: false, id: 'C1' }],
);

// Chat individual sin teléfono conocido (@lid): también se manda.
assert.deepEqual(readReceiptKeys([{ remoteJid: '111@lid', fromMe: false, id: 'E1' }]), [
  { remoteJid: '111@lid', fromMe: false, id: 'E1' },
]);

// Estados y canales siguen fuera.
assert.deepEqual(
  readReceiptKeys([
    { remoteJid: 'status@broadcast', fromMe: false, id: 'D1' },
    { remoteJid: '1@newsletter', fromMe: false, id: 'D2' },
  ]),
  [],
);

console.log('conectaia-read-keys: OK');
