/**
 * conectaia — TD-EVO-UNAVAILABLE-001. Muchas empresas mandan mensajes que llegan a los dispositivos vinculados sin cifrar,
 * como <unavailable>. Baileys 7.0.0-rc.9 los ackeaba y descartaba en silencio: nunca llegaban a Evolution ni a ConectaIA.
 * Backport de Baileys 7.2.x: se pide el contenido al teléfono (PLACEHOLDER_MESSAGE_RESEND) y el stub sigue hacia upsertMessage.
 * Cuentas «hosted» (servicio seguro de Meta) y sender_drop: el teléfono no responde, sólo se marca el motivo en el stub.
 *
 * El test extrae del `messages-recv.js` REAL el bloque de NO_MESSAGE_FOUND_ERROR_TEXT y lo ejecuta con nodos de ejemplo.
 * Ejecutar: npx tsx test/baileys-unavailable-resend.test.ts   |   BAILEYS_DIR=/ruta/a/baileys-sin-parche npx tsx ... (debe FALLAR)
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

const constsSrc = slice('const CONECTAIA_EXCLUDED_PLACEHOLDER_TYPES', 'const requestPlaceholderResend');
const blockSrc = slice(
  'if (msg.messageStubParameters?.[0] === NO_MESSAGE_FOUND_ERROR_TEXT) {',
  '// Sin return: sigue a upsertMessage',
);
// MISSING_KEYS sigue ackeando y saliendo; NO_MESSAGE_FOUND ya no está en ese return
assert.doesNotMatch(
  src,
  /MISSING_KEYS_ERROR_TEXT \|\|\s*msg\.messageStubParameters\?\.\[0\] === NO_MESSAGE_FOUND_ERROR_TEXT\) \{\s*return sendMessageAck/,
  'NO_MESSAGE_FOUND_ERROR_TEXT todavía se descarta con return',
);

const NOW = 1_800_000_000;
const NO_MSG = 'Message absent from node';

async function run(unavailable: Record<string, string> | undefined, ageSeconds = 60) {
  const msg = {
    key: { remoteJid: '56911111111@s.whatsapp.net', fromMe: false, id: 'ABC123', participant: undefined },
    messageTimestamp: NOW - ageSeconds,
    messageStubParameters: [NO_MSG],
  };
  const node = { tag: 'message', attrs: {}, content: unavailable ? [{ tag: 'unavailable', attrs: unavailable }] : [] };
  const resends: unknown[] = [];
  let acks = 0;
  const factory = new Function(
    'msg', 'node', 'getBinaryNodeChild', 'logger', 'toNumber', 'unixTimestampSeconds', 'requestPlaceholderResend',
    'sendMessageAck', 'NO_MESSAGE_FOUND_ERROR_TEXT',
    `return (async () => {\n${constsSrc}\n${blockSrc}\n}\nreturn 'fallthrough';\n})();`,
  ) as (...a: unknown[]) => Promise<unknown>;
  const result = await factory(
    msg, node,
    (n: { content: Array<{ tag: string }> }, tag: string) => n.content.find((c) => c.tag === tag),
    { debug() {}, info() {}, warn() {} },
    (t: number) => t, () => NOW,
    async (key: unknown) => { resends.push(key); return 'REQ1'; },
    async () => { acks++; },
    NO_MSG,
  );
  return { result, resends, acks, stub: msg.messageStubParameters };
}

(async () => {
  // Empresa normal / anuncio (sin tipo o con tipo no excluido): se pide al teléfono, se ackea y sigue al upsert
  for (const un of [undefined, { type: 'unknown' }]) {
    const r = await run(un);
    assert.equal(r.result, 'fallthrough');
    assert.equal(r.acks, 1);
    assert.deepEqual(r.resends, [{ remoteJid: '56911111111@s.whatsapp.net', fromMe: false, id: 'ABC123', participant: undefined }]);
  }
  // Cuenta en servicio seguro de Meta y chat restringido: sin petición, stub con motivo, sigue al upsert
  for (const [un, why] of [[{ hosted: 'true' }, 'hosted'], [{ type: 'sender_drop' }, 'sender_drop']] as const) {
    const r = await run(un);
    assert.equal(r.result, 'fallthrough');
    assert.equal(r.acks, 1);
    assert.deepEqual(r.resends, []);
    assert.deepEqual(r.stub, [NO_MSG, why]);
  }
  // Tipos excluidos (ver una vez, bots…) y mensajes de más de 14 días: sólo ack, sin petición
  for (const r of [await run({ type: 'view_once' }), await run(undefined, 15 * 24 * 3600)]) {
    assert.equal(r.result, undefined, 'debe salir con return');
    assert.equal(r.acks, 1);
    assert.deepEqual(r.resends, []);
  }
  console.log('baileys-unavailable-resend: OK');
})().catch((e) => { console.error(e); process.exit(1); });
