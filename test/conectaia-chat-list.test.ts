/**
 * conectaia (TD-EVO-CHAT-LIST-001) — GET /chat/findChatList: chats que Evolution conoce aunque no tengan mensajes.
 *
 * Ejecutar: npx tsx test/conectaia-chat-list.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { isTrueParam, mapChatListRows } from '../src/utils/conectaia-chat-list';

let failed = 0;
function t(name: string, fn: () => void) {
  try { fn(); console.log('ok  -', name); } catch (e) { failed++; console.log('FAIL-', name, '\n     ', (e as Error).message.split('\n')[0]); }
}

const rows = [
  { remoteJid: 'a@s.whatsapp.net', pushName: ' Ana ', createdAt: new Date('2026-12-01T10:00:00Z'), updatedAt: '2026-12-02T10:00:00Z', unreadMessages: 2, hasMessages: true },
  { remoteJid: 'b@lid', pushName: null, createdAt: null, updatedAt: null, unreadMessages: null, hasMessages: false },
  { remoteJid: 'b@lid', pushName: 'dup', createdAt: null, updatedAt: null, unreadMessages: 0, hasMessages: false },
  { remoteJid: '', pushName: 'x', createdAt: null, updatedAt: null, unreadMessages: 0, hasMessages: false },
  { remoteJid: 'sin-arroba', pushName: 'x', createdAt: null, updatedAt: null, unreadMessages: 0, hasMessages: false },
];

t('mapea fechas a ISO, recorta nombre, ignora jid vacío/sin @ y duplicados', () => {
  const out = mapChatListRows(rows as any);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { remoteJid: 'a@s.whatsapp.net', pushName: 'Ana', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z', unreadMessages: 2, hasMessages: true });
  assert.deepEqual(out[1], { remoteJid: 'b@lid', pushName: null, createdAt: null, updatedAt: null, unreadMessages: 0, hasMessages: false });
});

t('onlyEmpty deja sólo los chats sin mensajes', () => {
  const out = mapChatListRows(rows as any, { onlyEmpty: true });
  assert.deepEqual(out.map((c) => c.remoteJid), ['b@lid']);
});

t('isTrueParam', () => {
  assert.equal(isTrueParam('true'), true);
  assert.equal(isTrueParam('1'), true);
  assert.equal(isTrueParam(undefined), false);
  assert.equal(isTrueParam('false'), false);
});

t('la ruta, el controlador y el servicio existen', () => {
  assert.match(readFileSync('src/api/routes/chat.router.ts', 'utf8'), /routerPath\('findChatList'\)/);
  assert.match(readFileSync('src/api/controllers/chat.controller.ts', 'utf8'), /findChatList\(/);
  const svc = readFileSync('src/api/services/channel.service.ts', 'utf8');
  assert.match(svc, /public async findChatList/);
  assert.match(svc, /FROM "Chat" c/);
});

if (failed) { console.log(`\n${failed} fallaron`); process.exit(1); }
console.log('\ntodo ok');
