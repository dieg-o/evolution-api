/**
 * conectaia — filtro del webhook PRESENCE_UPDATE: sin grupos; el mismo estado del mismo chat, máximo uno cada 5 s;
 * un cambio de estado pasa siempre. Ejecutar: npx tsx test/presence-filter.test.ts (sin red, sin DB).
 * Payload real de Baileys rc.9 (presence.update): { id: chatJid, presences: { [participantJid]: { lastKnownPresence } } }.
 */
import assert from 'node:assert/strict';

import { ConectaiaPresenceFilter, PRESENCE_DEDUPE_WINDOW_MS } from '../src/utils/conectaia-presence-filter';

let t = 0;
const filter = new ConectaiaPresenceFilter(PRESENCE_DEDUPE_WINDOW_MS, () => t);
const p = (id: string, state: string, participant = id) => ({ id, presences: { [participant]: { lastKnownPresence: state } } });

// 1:1 escribiendo sin parar (un aviso por segundo): pasa el primero y luego uno cada 5 s → el indicador (10 s) no se apaga.
const sent: number[] = [];
for (t = 0; t <= 12_000; t += 1_000) if (filter.shouldForward(p('111@lid', 'composing'))) sent.push(t);
assert.deepEqual(sent, [0, 5_000, 10_000]);

// Cambio de estado: pasa al instante, aunque sea dentro de la ventana.
t = 12_500;
assert.equal(filter.shouldForward(p('111@lid', 'paused')), true);
t = 12_600;
assert.equal(filter.shouldForward(p('111@lid', 'composing')), true);

// Cada chat lleva su propia ventana.
assert.equal(filter.shouldForward(p('56911112222@s.whatsapp.net', 'composing')), true);

// Grupos: nunca.
assert.equal(filter.shouldForward(p('120363000000000000@g.us', 'composing', '222@lid')), false);

// Payload raro: no se reenvía.
assert.equal(filter.shouldForward({ id: '' }), false);
assert.equal(filter.shouldForward({} as never), false);

console.log('presence-filter: ok');
