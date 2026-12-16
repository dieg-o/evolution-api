/**
 * conectaia (TD-WA-NOTICES-001) — avisos de empresa «sólo en el teléfono» y de mensajes temporales.
 * Ejecutar: npx tsx test/conectaia-notice.test.ts (sin red, sin DB, sin socket, sin dependencias).
 */
import assert from 'node:assert/strict';

import {
  CONECTAIA_NOTICE_KEY,
  conectaiaNoticeOf,
  isIndividualChatJid,
  PROTOCOL_EPHEMERAL_SETTING,
  withConectaiaNotice,
} from '../src/utils/conectaia-notice';

const key = (remoteJid: string, id = 'ABC') => ({ remoteJid, fromMe: false, id });
const stub = (reason: string, remoteJid = '56911112222@s.whatsapp.net') => ({
  key: key(remoteJid),
  messageStubType: 2,
  messageStubParameters: ['Message absent from node', reason],
});

// Empresa con servicio seguro de Meta y mensaje descartado por quien lo envía.
assert.deepEqual(conectaiaNoticeOf(stub('hosted'), 'notify'), { kind: 'unavailable', reason: 'hosted' });
assert.deepEqual(conectaiaNoticeOf(stub('sender_drop'), 'notify'), { kind: 'unavailable', reason: 'sender_drop' });
assert.deepEqual(conectaiaNoticeOf(stub('hosted', '123456789@lid'), 'notify'), { kind: 'unavailable', reason: 'hosted' });

// Lo que el teléfono sí reenvía (o no se pide) no es aviso: lo maneja el parche de Baileys.
assert.equal(conectaiaNoticeOf(stub('view_once'), 'notify'), null);
assert.equal(conectaiaNoticeOf({ key: key('5691@s.whatsapp.net'), messageStubParameters: ['Message absent from node'] }, 'notify'), null);
assert.equal(conectaiaNoticeOf({ key: key('5691@s.whatsapp.net'), messageStubParameters: ['Bad MAC', 'hosted'] }, 'notify'), null);
// Si ya trae contenido, es un mensaje real.
assert.equal(conectaiaNoticeOf({ ...stub('hosted'), message: { conversation: 'hola' } }, 'notify'), null);

// Mensajes temporales.
const eph = (exp: unknown, remoteJid = '56911112222@s.whatsapp.net') => ({
  key: key(remoteJid),
  message: { protocolMessage: { type: PROTOCOL_EPHEMERAL_SETTING, ephemeralExpiration: exp } },
});
assert.deepEqual(conectaiaNoticeOf(eph(604800), 'notify'), { kind: 'ephemeral', expiration: 604800 });
assert.deepEqual(conectaiaNoticeOf(eph(0), 'append'), { kind: 'ephemeral', expiration: 0 });
assert.deepEqual(conectaiaNoticeOf(eph(undefined), 'notify'), { kind: 'ephemeral', expiration: 0 });
assert.deepEqual(conectaiaNoticeOf(eph({ toNumber: () => 86400 }), 'notify'), { kind: 'ephemeral', expiration: 86400 });
assert.deepEqual(
  conectaiaNoticeOf(
    {
      key: key('56911112222@s.whatsapp.net'),
      message: { ephemeralMessage: { message: { protocolMessage: { type: 3, ephemeralExpiration: 7776000 } } } },
    },
    'notify',
  ),
  { kind: 'ephemeral', expiration: 7776000 },
);
// Otros protocolMessage (borrar = 0, editar = 14) siguen su camino.
assert.equal(conectaiaNoticeOf({ key: key('5691@s.whatsapp.net'), message: { protocolMessage: { type: 0 } } }, 'notify'), null);
assert.equal(conectaiaNoticeOf({ key: key('5691@s.whatsapp.net'), message: { protocolMessage: { type: 14 } } }, 'notify'), null);

// Fuera: grupos, estados, canales, difusión, historial y mensajes sin id.
assert.equal(conectaiaNoticeOf(eph(0, '1203630@g.us'), 'notify'), null);
assert.equal(conectaiaNoticeOf(stub('hosted', 'status@broadcast'), 'notify'), null);
assert.equal(conectaiaNoticeOf(stub('hosted', '1203630@newsletter'), 'notify'), null);
assert.equal(conectaiaNoticeOf(stub('hosted'), 'history'), null);
assert.equal(conectaiaNoticeOf({ ...stub('hosted'), key: { remoteJid: '5691@s.whatsapp.net' } }, 'notify'), null);
assert.equal(conectaiaNoticeOf(null, 'notify'), null);
assert.equal(isIndividualChatJid('5691@c.us'), true);
assert.equal(isIndividualChatJid('5691'), false);

// El mensaje que viaja conserva la clave y lleva el aviso como único contenido.
const sent = withConectaiaNotice({ ...stub('hosted'), pushName: 'Empresa' }, { kind: 'unavailable', reason: 'hosted' });
assert.deepEqual(sent.message, { [CONECTAIA_NOTICE_KEY]: { kind: 'unavailable', reason: 'hosted' } });
assert.equal(sent.key.id, 'ABC');
assert.equal(sent.pushName, 'Empresa');
assert.ok(CONECTAIA_NOTICE_KEY.includes('Message')); // getContentType de Baileys sólo reconoce claves con «Message»

console.log('conectaia-notice: ok');
