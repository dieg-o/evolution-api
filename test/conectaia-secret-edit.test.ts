/**
 * conectaia (TD-EVO-SECRET-EDIT-001 / TD-EVO-HISTORY-UNREAD-001) — Ejecutar: npx tsx test/conectaia-secret-edit.test.ts
 */
import assert from 'node:assert/strict';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';

import { isHistoryRevoke } from '../src/utils/conectaia-history-revoke';
import { historyUnreadEntries } from '../src/utils/conectaia-history-unread';
import { editorJids, keepMessageSecret, openSecretEdit, secretEditOf, toBytes } from '../src/utils/conectaia-secret-edit';

// Cifra como WhatsApp, derivando la clave a mano (HKDF escrito con HMAC) para no probar el código contra sí mismo.
const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest();
function seal(text: string, secret: Buffer, id: string, jid: string) {
  const info = Buffer.concat([Buffer.from(`${id}${jid}${jid}Message Edit`), Buffer.from([1])]);
  const key = hmac(hmac(Buffer.alloc(32), secret), info);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(text), c.final(), c.getAuthTag()]);
  return { secretEncryptedMessage: { targetMessageKey: { id }, encPayload: body, encIv: iv, secretEncType: 2 } };
}

const secret = randomBytes(32);
const message = seal('final', secret, 'M1', '111@lid');
const edit = secretEditOf(message)!;
assert.equal(openSecretEdit(edit, secret.toString('base64'), ['56911@s.whatsapp.net', '111@lid'])?.toString(), 'final');
console.log('ok  - abre la edición con el secreto guardado, probando las identidades del autor');

assert.equal(openSecretEdit(edit, secret, ['222@lid']), null);
assert.equal(openSecretEdit(edit, randomBytes(32), ['111@lid']), null);
assert.equal(openSecretEdit(edit, undefined, ['111@lid']), null);
console.log('ok  - otro autor, otro secreto o sin secreto: no se abre');

const stored = JSON.parse(JSON.stringify(message));
assert.equal(openSecretEdit(secretEditOf(stored)!, { ...secret }, ['111@lid'])?.toString(), 'final');
assert.equal(toBytes({ a: 'x' }), null);
assert.equal(secretEditOf({ secretEncryptedMessage: { ...message.secretEncryptedMessage, secretEncType: 1 } }), null);
assert.equal(secretEditOf({ conversation: 'hola' }), null);
console.log('ok  - lee los bytes como quedan guardados; lo que no es edición de mensaje se ignora');

assert.deepEqual(editorJids({ remoteJid: 'g@g.us', participant: '9:3@lid', participantAlt: '56@s.whatsapp.net' }, {}), [
  '9@lid',
  '56@s.whatsapp.net',
]);
assert.deepEqual(editorJids({ remoteJid: '111@lid', fromMe: true }, { id: '56:4@s.whatsapp.net', lid: '7:4@lid' }), [
  '7@lid',
  '56@s.whatsapp.net',
]);
console.log('ok  - el autor es quien escribe, nunca el grupo ni el otro lado del chat');

const original = { conversation: 'a', messageContextInfo: { messageSecret: 's' } };
assert.deepEqual(keepMessageSecret({ conversation: 'b' }, original), {
  conversation: 'b',
  messageContextInfo: { messageSecret: 's' },
});
assert.equal(keepMessageSecret(undefined, original), undefined);
console.log('ok  - la segunda edición también se podrá abrir');

assert.deepEqual(
  historyUnreadEntries([{ id: 'a', unreadCount: 3 }, { id: 'b', unreadCount: 0 }, { id: 'c', markedAsUnread: true }, { id: '' }, null], 'i'),
  [
    { remoteJid: 'a', instanceId: 'i', unread: 3 },
    { remoteJid: 'c', instanceId: 'i', unread: 1 },
  ],
);
assert.equal(isHistoryRevoke({ key: { id: 'A' }, message: { protocolMessage: { type: 0, key: { id: 'A' } } } }), true);
assert.equal(isHistoryRevoke({ key: { id: 'A' }, message: { protocolMessage: { type: 0, key: { id: 'B' } } } }), false);
assert.equal(isHistoryRevoke({ key: { id: 'A' }, message: { conversation: 'x' } }), false);
console.log('ok  - no leídos y eliminados del historial');
