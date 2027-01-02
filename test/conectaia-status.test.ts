/**
 * conectaia (TD-WA-STATUS-001) — estados de WhatsApp hacia ConectaIA.
 * Ejecutar: npx tsx test/conectaia-status.test.ts (sin red, sin DB, sin socket, sin dependencias).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { conectaiaStatusOf, ignoresConectaiaBroadcast, isConectaiaStatusJid, STATUS_JID } from '../src/utils/conectaia-status';

const NOW = 1_800_000_000;
const status = (message: any, extra: any = {}) => ({
  key: { remoteJid: STATUS_JID, fromMe: false, id: 'S1', participant: '123@lid', remoteJidAlt: '56911112222@s.whatsapp.net' },
  messageTimestamp: NOW - 60,
  pushName: 'Ana',
  message,
  ...extra,
});

// Interruptor: apagado se descarta todo lo @broadcast (como siempre); encendido pasan sólo los estados.
assert.equal(ignoresConectaiaBroadcast(STATUS_JID, false), true);
assert.equal(ignoresConectaiaBroadcast(STATUS_JID, undefined), true);
assert.equal(ignoresConectaiaBroadcast(STATUS_JID, true), false);
assert.equal(ignoresConectaiaBroadcast('1700000000@broadcast', true), true);
assert.equal(ignoresConectaiaBroadcast('1700000000@broadcast', false), true);
for (const jid of ['56911112222@s.whatsapp.net', '123@lid', '1-2@g.us', undefined]) {
  assert.equal(ignoresConectaiaBroadcast(jid, true), false);
  assert.equal(isConectaiaStatusJid(jid), false);
}

// Foto: sólo viaja la foto (sin claves de grupo ni otros datos), con la misma key.
const image = { url: 'https://mmg.whatsapp.net/x', mediaKey: 'AA==', caption: 'Hola' };
const photo = conectaiaStatusOf(status({ senderKeyDistributionMessage: { groupId: 'x' }, imageMessage: image }), NOW);
assert.deepEqual(photo?.message.message, { imageMessage: image });
assert.equal(photo?.message.key.remoteJidAlt, '56911112222@s.whatsapp.net');
assert.equal(photo?.style, null);

// Texto: conserva los colores aparte.
const text = conectaiaStatusOf(status({ extendedTextMessage: { text: 'Abierto hoy', backgroundArgb: 4278190335, font: 1, contextInfo: {} } }), NOW);
assert.deepEqual(text, { message: status({ conversation: 'Abierto hoy' }), style: { backgroundArgb: 4278190335, font: 1 } });
assert.equal(conectaiaStatusOf(status({ conversation: 'Hola' }), NOW)?.style, null);

// Envuelto.
assert.deepEqual(conectaiaStatusOf(status({ ephemeralMessage: { message: { imageMessage: image } } }), NOW)?.message.message, { imageMessage: image });

// Borrado por su autor: sólo el id, aunque sea viejo.
const revoke = conectaiaStatusOf(status({ protocolMessage: { type: 0, key: { id: 'S0', remoteJid: STATUS_JID } } }, { messageTimestamp: 1 }), NOW);
assert.deepEqual(revoke?.message.message, { protocolMessage: { type: 0, key: { id: 'S0' } } });

// Nada que mostrar.
assert.equal(conectaiaStatusOf(status({ reactionMessage: { text: '❤️' } }), NOW), null);
assert.equal(conectaiaStatusOf(status({ senderKeyDistributionMessage: {} }), NOW), null);
assert.equal(conectaiaStatusOf(status({ protocolMessage: { type: 3 } }), NOW), null);
assert.equal(conectaiaStatusOf(status(undefined), NOW), null);
assert.equal(conectaiaStatusOf(status({ conversation: 'viejo' }, { messageTimestamp: NOW - 86_400 }), NOW), null);
assert.equal(conectaiaStatusOf(status({ conversation: 'Long' }, { messageTimestamp: { toNumber: () => NOW - 86_400 } }), NOW), null);
assert.equal(conectaiaStatusOf({ ...status({ conversation: 'x' }), key: { remoteJid: '56911112222@s.whatsapp.net', id: 'A' } }, NOW), null);

// El servicio corta el camino del estado ANTES de guardar, avisar a bots o marcar como visto.
const service = readFileSync('src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts', 'utf8');
const upsert = service.slice(service.indexOf("'messages.upsert': async ("));
const branch = upsert.indexOf('if (isConectaiaStatusJid(received.key?.remoteJid)) {');
assert.ok(branch > 0);
for (const later of ['readMessages([received.key])', 'prismaRepository.message.create', 'chatbotController.emit', 'this.profilePicture(']) {
  assert.ok(upsert.indexOf(later) > branch, later);
}
const body = upsert.slice(branch, upsert.indexOf('conectaiaNoticeOf(received, type)'));
assert.ok(/continue;\s*}/.test(body) && !/prismaRepository|readMessages/.test(body));

console.log('conectaia-status: ok');
