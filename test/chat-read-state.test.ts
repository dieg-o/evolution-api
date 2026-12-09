/**
 * conectaia — CHATS_UPDATE lleva sólo el estado de lectura sincronizado desde otro dispositivo (0 = leído, -1 = no leído).
 *
 * Ejecutar: npx tsx test/chat-read-state.test.ts   (sin red, sin DB).
 * Los casos son las formas REALES que emite Baileys 7.0.0-rc.9:
 *  - markChatAsReadAction (lib/Utils/chat-utils.js): { id, unreadCount: 0 | -1 | null, conditional }
 *  - mensaje nuevo (lib/Utils/process-message.js): { id, conversationTimestamp, unreadCount: n>0, messages }
 */
import assert from 'node:assert/strict';

import { chatReadStateEntries } from '../src/utils/conectaia-chat-read-state';

const conditional = () => true;

// Leído / marcado como no leído en el celular → se reenvían tal cual (sin `conditional` ni nada más).
assert.deepEqual(
  chatReadStateEntries(
    [
      { id: '56911112222@s.whatsapp.net', unreadCount: 0, conditional } as never,
      { id: '123456789@lid', unreadCount: -1, conditional } as never,
      { id: '120363000000000000@g.us', unreadCount: 0 },
    ],
    'org_x',
  ),
  [
    { remoteJid: '56911112222@s.whatsapp.net', instanceId: 'org_x', unreadCount: 0 },
    { remoteJid: '123456789@lid', instanceId: 'org_x', unreadCount: -1 },
    { remoteJid: '120363000000000000@g.us', instanceId: 'org_x', unreadCount: 0 },
  ],
);

// Incrementos por mensaje nuevo, el null del sync inicial y updates sin contador → nada (no hay webhook).
assert.deepEqual(
  chatReadStateEntries(
    [
      { id: '56911112222@s.whatsapp.net', unreadCount: 1 },
      { id: '56911112222@s.whatsapp.net', unreadCount: 3 },
      { id: '56911112222@s.whatsapp.net', unreadCount: null },
      { id: '56911112222@s.whatsapp.net' },
      { id: '', unreadCount: 0 },
      null,
      undefined,
    ],
    'org_x',
  ),
  [],
);

console.log('chat-read-state: ok');
