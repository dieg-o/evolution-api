/**
 * conectaia (TD-INBOX-ARCHIVE-SYNC-001) — archivar/desarchivar en el teléfono → CHATS_UPDATE, e importación de la foto.
 *
 * Ejecutar: npx tsx test/conectaia-chat-archive-state.test.ts   (sin red, sin DB).
 * Formas REALES de Baileys 7.0.0-rc.9:
 *  - archiveChatAction (lib/Utils/chat-utils.js): { id, archived: boolean, conditional }
 *  - mensaje nuevo con «desarchivar al recibir» (lib/Utils/process-message.js):
 *    { id, messages, conversationTimestamp, unreadCount, archived: false, readOnly: false }
 *  - mutación decodificada (decodeSyncdMutations): { index: ['archive', jid], syncAction: { value: { archiveChatAction } } }
 */
import assert from 'node:assert/strict';

import {
  archiveImportEntries,
  archiveStatesFromMutations,
  chatArchiveStateEntries,
  importArchivedChatStates,
} from '../src/utils/conectaia-chat-archive-state';
import { chatReadStateEntries } from '../src/utils/conectaia-chat-read-state';

const conditional = () => true;

// Archivado / desarchivado desde el app-state → se reenvía.
assert.deepEqual(
  chatArchiveStateEntries(
    [
      { id: '56911112222@s.whatsapp.net', archived: true, conditional } as never,
      { id: '123456789@lid', archived: false },
      { id: '120363000000000000@g.us', archived: true },
    ],
    'org_x',
  ),
  [
    { remoteJid: '56911112222@s.whatsapp.net', instanceId: 'org_x', archived: true },
    { remoteJid: '123456789@lid', instanceId: 'org_x', archived: false },
    { remoteJid: '120363000000000000@g.us', instanceId: 'org_x', archived: true },
  ],
);

// Desarchivado automático por mensaje nuevo, updates sin `archived`, jids inválidos → nada.
assert.deepEqual(
  chatArchiveStateEntries(
    [
      { id: '56911112222@s.whatsapp.net', archived: false, messages: [{}], conversationTimestamp: 1, unreadCount: 1 } as never,
      { id: '56911112222@s.whatsapp.net', archived: false, conversationTimestamp: 1 } as never,
      { id: '56911112222@s.whatsapp.net', unreadCount: 0 } as never,
      { id: '56911112222@s.whatsapp.net', archived: null },
      { id: 'status@broadcast', archived: true },
      { id: '', archived: true },
      null,
    ],
    'org_x',
  ),
  [],
);

// Las entradas de archivo no se cuelan en el filtro de lectura (ConectaIA viejo las ignora).
assert.deepEqual(chatReadStateEntries([{ id: '56911112222@s.whatsapp.net', archived: true } as never], 'org_x'), []);

// Mutaciones: sólo índice archive; la última gana.
const m = (jid: string, archived: boolean | null, kind = 'archive') => ({
  index: [kind, jid],
  syncAction: { value: kind === 'archive' ? { archiveChatAction: { archived } } : { pinAction: { pinned: true } } },
});
const states = archiveStatesFromMutations([
  m('a@s.whatsapp.net', true),
  m('b@lid', false),
  m('c@g.us', true, 'pin_v1'),
  m('a@s.whatsapp.net', false),
  m('d@s.whatsapp.net', null),
  { index: ['markChatAsRead', 'e@s.whatsapp.net'], syncAction: { value: {} } },
  { index: 'nope' },
  null,
]);
assert.deepEqual([...states.entries()], [
  ['a@s.whatsapp.net', false],
  ['b@lid', false],
  ['d@s.whatsapp.net', false],
]);

// Importación: foto + parches + has_more_patches; sólo lectura (deps falsas, sin red).
const run = async () => {
  const queries: Array<[number, boolean]> = [];
  const state = (v: number) => ({ version: v, hash: Buffer.alloc(0), indexValueMap: {} });
  const res = await importArchivedChatStates({
    async queryCollection(version, snapshot) {
      queries.push([version, snapshot]);
      return { round: queries.length };
    },
    async extract(r) {
      const round = (r as { round: number }).round;
      if (round === 1) return { regular_low: { snapshot: 'S', patches: ['p1'], hasMorePatches: true } };
      return { regular_low: { patches: ['p2'], hasMorePatches: false } };
    },
    async decodeSnapshot() {
      return { state: state(10), mutationMap: { x: m('x@s.whatsapp.net', true), y: m('y@s.whatsapp.net', true) } };
    },
    async decodePatches(patches, st) {
      if (patches[0] === 'p1') return { state: state(st.version + 1), mutationMap: { y: m('y@s.whatsapp.net', false) } };
      return { state: state(st.version + 1), mutationMap: { z: m('z@g.us', true) } };
    },
  });
  assert.deepEqual(queries, [
    [0, true],
    [11, false],
  ]);
  assert.deepEqual(res, { archived: ['x@s.whatsapp.net', 'z@g.us'], unarchived: ['y@s.whatsapp.net'], version: 12, patchesApplied: true });
  assert.deepEqual(archiveImportEntries(res, 'org_x'), [
    { remoteJid: 'x@s.whatsapp.net', instanceId: 'org_x', archived: true, source: 'import' },
    { remoteJid: 'z@g.us', instanceId: 'org_x', archived: true, source: 'import' },
    { remoteJid: 'y@s.whatsapp.net', instanceId: 'org_x', archived: false, source: 'import' },
  ]);

  // Un parche ilegible no tira la importación: queda la foto.
  const res2 = await importArchivedChatStates({
    queryCollection: async () => ({}),
    extract: async () => ({ regular_low: { snapshot: 'S', patches: ['bad'], hasMorePatches: true } }),
    decodeSnapshot: async () => ({ state: state(5), mutationMap: { x: m('x@s.whatsapp.net', true) } }),
    decodePatches: async () => {
      throw new Error('tried remove, but no previous op');
    },
  });
  assert.deepEqual(res2, { archived: ['x@s.whatsapp.net'], unarchived: [], version: 5, patchesApplied: false });

  // Sin foto → error (el endpoint responde 500 y no manda nada).
  await assert.rejects(
    importArchivedChatStates({
      queryCollection: async () => ({}),
      extract: async () => ({ regular_low: { patches: [], hasMorePatches: false } }),
      decodeSnapshot: async () => ({ state: state(1), mutationMap: {} }),
      decodePatches: async () => ({ state: state(1), mutationMap: {} }),
    }),
  );
  console.log('ok conectaia-chat-archive-state');
};
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
