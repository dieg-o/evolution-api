/**
 * conectaia — WhatsApp envía <status> a los dispositivos vinculados y espera un ack. Baileys 7.0.0-rc.9 los descarta sin ackear: el servidor
 * reentrega el mismo id en cada reconexión y cierra el stream cada ~50 min con `stream:error` → <ack class="status" type="media|text" id=…>
 * (sin `to`, sin `from`). Mismo arreglo que Evolution 2.3.8 (2f06ff24 + 821d511b).
 *
 * El test extrae del `messages-recv.js` REAL `sendMessageAck` y `handleStatus` y los ejecuta con los nodos del log de producción (.4).
 * Ejecutar: npx tsx test/baileys-status-ack.test.ts   |   BAILEYS_DIR=/ruta/a/baileys-sin-parche npx tsx ... (debe FALLAR)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(process.env.BAILEYS_DIR ?? 'node_modules/baileys');
const src = readFileSync(path.join(DIR, 'lib/Socket/messages-recv.js'), 'utf8');

function slice(startMarker: string, endMarker: string): string {
  const a = src.indexOf(startMarker);
  assert.ok(a >= 0, `no existe en messages-recv.js: ${startMarker}`);
  const b = src.indexOf(endMarker, a);
  assert.ok(b > a, `no se encontró el fin de: ${startMarker}`);
  return src.slice(a, b);
}

// Cableado: cola offline y listener online
assert.match(src, /\['status', handleStatus\]/, 'handleStatus no está en la cola de nodos offline');
assert.match(src, /ws\.on\('CB:status', async \(node\) => \{\s*await processNode\('status', node, 'handling status', handleStatus\);/, 'falta ws.on(CB:status)');

const sendAckSrc = slice('const sendMessageAck = async', 'const rejectCall');
const handleStatusSrc = slice('const handleStatus = async', 'const handleNotification');

async function run(node: Record<string, unknown>, failAck = false) {
  const sent: Array<{ tag: string; attrs: Record<string, string> }> = [];
  const calls: string[] = [];
  const errors: unknown[] = [];
  const trap = (name: string) => () => { calls.push(name); throw new Error(`no debe llamarse: ${name}`); };
  const factory = new Function('getBinaryNodeChild', 'authState', 'logger', 'sendNode', 'onUnexpectedError',
    'sendReceipt', 'sendReceipts', 'readMessages', 'ev', 'upsertMessage',
    `${sendAckSrc}\n${handleStatusSrc}\nreturn handleStatus;`) as (...a: unknown[]) => (n: unknown) => Promise<void>;
  const handleStatus = factory(
    () => undefined, { creds: { me: { id: '56900000000:1@s.whatsapp.net' } } }, { debug() {} },
    async (stanza: { tag: string; attrs: Record<string, string> }) => { if (failAck) throw new Error('socket closed'); sent.push(stanza); },
    (e: unknown) => errors.push(e),
    trap('sendReceipt'), trap('sendReceipts'), trap('readMessages'),
    { emit: trap('ev.emit'), buffer: trap('ev.buffer') }, trap('upsertMessage'),
  );
  await handleStatus(node);
  return { sent, calls, errors };
}

(async () => {
  // Nodos del log: reasonNode = fullErrorNode.content[0] → ack con attrs SÓLO {class, type, id}
  for (const type of ['media', 'text']) {
    const node = { tag: 'status', attrs: { id: type === 'media' ? '2A18564E0000000000' : '3A2C29D40000000000', type }, content: undefined };
    const { sent, calls, errors } = await run(node);
    assert.equal(sent.length, 1, 'debe enviar exactamente un ack');
    assert.equal(sent[0].tag, 'ack');
    // JSON descarta `to: undefined`, igual que la codificación binaria: la forma coincide con el log
    assert.deepEqual(JSON.parse(JSON.stringify(sent[0].attrs)), { id: node.attrs.id, class: 'status', type });
    assert.deepEqual(calls, [], 'sólo ackea: ni recibos de entrega/lectura, ni eventos, ni mensajes');
    assert.deepEqual(errors, []);
  }
  // Si el ack falla, no lanza (el loop offline no tiene catch) y lo reporta
  const failed = await run({ tag: 'status', attrs: { id: 'X', type: 'media' } }, true);
  assert.equal(failed.errors.length, 1);
  console.log('baileys-status-ack: OK');
})().catch((e) => { console.error(e); process.exit(1); });
