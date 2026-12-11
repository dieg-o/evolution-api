/**
 * conectaia — nombre verificado de una cuenta de empresa por usync `business`.
 * Ejecutar: npx tsx test/verified-name.test.ts (sin red, sin DB, sin socket).
 * Los certificados se arman con el mismo protobuf que decodifica Baileys (`proto.VerifiedNameCertificate`).
 */
import assert from 'node:assert/strict';

import { BinaryNode, proto, USyncQuery, USyncUser } from 'baileys';

import {
  cleanVerifiedName,
  ConectaiaUSyncBusinessProtocol,
  fetchVerifiedName,
  verifiedNameFromCertificate,
} from '../src/utils/conectaia-verified-name';

const cert = (verifiedName: string | null | undefined): Uint8Array => {
  const details = proto.VerifiedNameCertificate.Details.encode({ serial: 1, issuer: 'smb:wa', verifiedName }).finish();
  return proto.VerifiedNameCertificate.encode({ details, signature: new Uint8Array([1, 2, 3]) }).finish();
};

// Certificado → nombre.
assert.equal(verifiedNameFromCertificate(cert('PedidosYa')), 'PedidosYa');
assert.equal(verifiedNameFromCertificate(cert('  Pedidos   Ya  ')), 'Pedidos Ya');
assert.equal(verifiedNameFromCertificate(cert('')), null);
assert.equal(verifiedNameFromCertificate(cert('5491180590735')), null);
assert.equal(verifiedNameFromCertificate(new Uint8Array([0xff, 0xff, 0xff])), null);
assert.equal(verifiedNameFromCertificate(undefined), null);
assert.equal(cleanVerifiedName(42), null);
assert.equal(cleanVerifiedName('Café Ñandú'), 'Café Ñandú');

// Protocolo: lo que se pide y cómo se lee la respuesta.
const protocol = new ConectaiaUSyncBusinessProtocol();
assert.deepEqual(protocol.getQueryElement(), { tag: 'business', attrs: {}, content: [{ tag: 'verified_name', attrs: {} }] });
assert.equal(protocol.getUserElement(), null);
const businessNode = (content: BinaryNode['content']): BinaryNode => ({ tag: 'business', attrs: {}, content });
assert.equal(protocol.parser(businessNode([{ tag: 'verified_name', attrs: { v: '2' }, content: cert('PedidosYa') }])), 'PedidosYa');
assert.equal(protocol.parser(businessNode([])), null); // cuenta personal: <business/> sin verified_name
assert.equal(protocol.parser(businessNode(undefined)), null);
assert.equal(protocol.parser({ tag: 'status', attrs: {}, content: [] }), null);

// La respuesta usync real pasa por `USyncQuery.parseUSyncQueryResult` de Baileys con nuestro protocolo.
const realQuery = new USyncQuery().withMode('full').withContext('background');
realQuery.protocols.push(protocol);
const result = realQuery.parseUSyncQueryResult({
  tag: 'iq',
  attrs: { type: 'result' },
  content: [
    {
      tag: 'usync',
      attrs: {},
      content: [
        {
          tag: 'list',
          attrs: {},
          content: [
            {
              tag: 'user',
              attrs: { jid: '5491180590735@s.whatsapp.net' },
              content: [businessNode([{ tag: 'verified_name', attrs: {}, content: cert('PedidosYa') }])],
            },
          ],
        },
      ],
    },
  ],
});
assert.deepEqual(result?.list, [{ business: 'PedidosYa', id: '5491180590735@s.whatsapp.net' }]);

// fetchVerifiedName: arma la consulta como whatsmeow GetUserInfo y nunca lanza.
const run = async () => {
  let sent: any = null;
  const deps = (answer: () => Promise<any>) => ({
    newQuery: () => new USyncQuery() as any,
    newUser: (id: string) => new USyncUser().withId(id),
    execute: async (q: any) => {
      sent = q;
      return answer();
    },
  });

  const ok = await fetchVerifiedName(
    '5491180590735@s.whatsapp.net',
    deps(async () => ({ list: [{ id: '5491180590735@s.whatsapp.net', business: 'PedidosYa' }] })),
  );
  assert.equal(ok, 'PedidosYa');
  assert.equal(sent.mode, 'full');
  assert.equal(sent.context, 'background');
  assert.equal(sent.protocols.length, 1);
  assert.equal(sent.protocols[0].name, 'business');
  assert.equal(sent.users[0].id, '5491180590735@s.whatsapp.net');

  // Jid con dispositivo → sin dispositivo.
  await fetchVerifiedName('5491180590735:12@s.whatsapp.net', deps(async () => ({ list: [] })));
  assert.equal(sent.users[0].id, '5491180590735@s.whatsapp.net');

  // Cuenta personal (sin business), error de WhatsApp, respuesta vacía → null.
  assert.equal(await fetchVerifiedName('56911112222@s.whatsapp.net', deps(async () => ({ list: [{ id: '56911112222@s.whatsapp.net' }] }))), null);
  assert.equal(await fetchVerifiedName('56911112222@s.whatsapp.net', deps(async () => Promise.reject(new Error('boom')))), null);
  assert.equal(await fetchVerifiedName('56911112222@s.whatsapp.net', deps(async () => undefined)), null);

  // Grupos, difusión, basura: ni se consulta.
  sent = null;
  assert.equal(await fetchVerifiedName('120363000000000000@g.us', deps(async () => ({ list: [] }))), null);
  assert.equal(await fetchVerifiedName('status@broadcast', deps(async () => ({ list: [] }))), null);
  assert.equal(await fetchVerifiedName(undefined, deps(async () => ({ list: [] }))), null);
  assert.equal(sent, null);

  // Un WhatsApp que no responde no frena fetchProfile: corta en el tiempo dado.
  const t0 = Date.now();
  const slow = await fetchVerifiedName('56911112222@s.whatsapp.net', deps(() => new Promise(() => {})), 50);
  assert.equal(slow, null);
  assert.ok(Date.now() - t0 < 1_000);

  console.log('verified-name: ok');
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
