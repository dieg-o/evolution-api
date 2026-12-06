/**
 * conectaia — app-state-sync-key debe sobrevivir a guardar/leer en los TRES proveedores de auth (prisma, redis-db, provider-files).
 * Bug (evolution-api #2593/#2610): `AppStateSyncKeyData.create(value)` en vez de `.fromObject(value)` deja `keyData` sin normalizar →
 * HKDF con un keyData incorrecto → «error:1C800064:Provider routines::bad decrypt» y app-state sin decodificar (agenda nunca llega).
 *
 * Ejecutar: npx tsx test/app-state-key.test.ts   (necesita `baileys` instalado; no usa red, ni DB, ni Redis).
 * Cada proveedor se ejercita por su ruta REAL (`keys.set` → almacenamiento simulado → instancia nueva → `keys.get`).
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'appstate-'));
const stubs: Record<string, unknown> = {
  '@api/server.module': { prismaRepository: { session: { _m: new Map<string, string>(),
    async findUnique({ where }: any) { const v = this._m.get(where.sessionId); return v === undefined ? null : { sessionId: where.sessionId, creds: v }; },
    async create({ data }: any) { this._m.set(data.sessionId, data.creds); },
    async update({ where, data }: any) { this._m.set(where.sessionId, data.creds); },
    async delete({ where }: any) { this._m.delete(where.sessionId); } } } },
  '@config/env.config': { configService: { get: (k: string) => (k === 'CACHE' ? { REDIS: { ENABLED: false, SAVE_INSTANCES: false } } : {}) } },
  '@config/logger.config': { Logger: class { info() {} warn() {} error() {} log() {} verbose() {} debug() {} } },
  '@config/path.config': { INSTANCE_DIR: TMP },
  'class-validator': { isNotEmpty: (v: unknown) => v !== undefined && v !== null && v !== '' },
};
const origLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: unknown[]) {
  return request in stubs ? stubs[request] : origLoad.call(this, request, ...rest);
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
const baileys = require('baileys');
const { proto, BufferJSON, initAuthCreds } = baileys;
// `mutationKeys` no se exporta: misma derivación que Utils/chat-utils.js (HKDF 160 bytes, info 'WhatsApp Mutation Keys').
const mutationKeys = async (keyData: Uint8Array) => {
  const e: Uint8Array = await baileys.hkdf(keyData, 160, { info: 'WhatsApp Mutation Keys' });
  return { indexKey: e.slice(0, 32), valueEncryptionKey: e.slice(32, 64), valueMacKey: e.slice(64, 96), snapshotMacKey: e.slice(96, 128), patchMacKey: e.slice(128, 160) };
};

const original = () => {
  const x = proto.Message.AppStateSyncKeyData.create({ keyData: randomBytes(32), fingerprint: { rawId: 7, currentIndex: 2, deviceIndexes: [0, 1] }, timestamp: 1700000000000 });
  // como llega de WhatsApp: decodificado desde protobuf
  return proto.Message.AppStateSyncKeyData.decode(proto.Message.AppStateSyncKeyData.encode(x).finish());
};

const failures: string[] = [];
async function check(label: string, roundTrip: (id: string, k: any) => Promise<any>) {
  try { await checkOne(label, roundTrip); } catch (e: any) { failures.push(e.message); console.log('FAIL ' + e.message); }
}
async function checkOne(label: string, roundTrip: (id: string, k: any) => Promise<any>) {
  const k = original();
  const got = await roundTrip('AAAAAF0=', k);
  assert.ok(got, `${label}: no devolvió la clave`);
  assert.ok(Buffer.isBuffer(got.keyData) || got.keyData instanceof Uint8Array, `${label}: keyData no es binario (${Object.prototype.toString.call(got.keyData)})`);
  assert.equal(Buffer.compare(Buffer.from(got.keyData), Buffer.from(k.keyData)), 0, `${label}: keyData distinto byte a byte`);
  const a = await mutationKeys(k.keyData);
  const b = await mutationKeys(got.keyData);
  for (const f of Object.keys(a)) assert.equal(Buffer.compare(Buffer.from(a[f]), Buffer.from(b[f])), 0, `${label}: mutationKeys().${f} distinto`);
  console.log(`ok  ${label}`);
}

async function main() {
  const prismaMod = require('../src/utils/use-multi-file-auth-state-prisma').default;
  const redisMod = require('../src/utils/use-multi-file-auth-state-redis-db').useMultiFileAuthStateRedisDb;
  const filesMod = require('../src/utils/use-multi-file-auth-state-provider-files').AuthStateProvider;
  const { CacheService } = require('../src/api/services/cache.service');

  await check('prisma (creds en DB, claves en disco)', async (id, k) => {
    const a = await prismaMod('inst1', null);
    await a.state.keys.set({ 'app-state-sync-key': { [id]: k } });
    const b = await prismaMod('inst1', null); // «reinicio»: instancia nueva
    return (await b.state.keys.get('app-state-sync-key', [id]))[id];
  });

  await check('redis-db (hash de Redis, JSON con BufferJSON)', async (id, k) => {
    const store = new Map<string, Map<string, string>>();
    const fake = { // ICache sobre un Map de strings, igual que Redis
      async hGet(key: string, f: string) { return store.get(key)?.get(f) ?? null; },
      async hSet(key: string, f: string, v: string) { (store.get(key) ?? store.set(key, new Map()).get(key)!).set(f, v); },
      async hDelete() { return 0; }, async get() { return null; }, async set() {}, async has() { return false; }, async delete() {}, async keys() { return []; }, async deleteAll() {},
    };
    const cache = new CacheService(fake);
    const a = await redisMod('inst2', cache);
    await a.state.keys.set({ 'app-state-sync-key': { [id]: k } });
    const b = await redisMod('inst2', cache);
    return (await b.state.keys.get('app-state-sync-key', [id]))[id];
  });

  await check('provider-files (servidor de archivos, cuerpo JSON)', async (id, k) => {
    const files = new Map<string, string>();
    const pf = {
      async create() { return [{}, null]; },
      async write(_i: string, key: string, body: { data: string }) { files.set(key, body.data); return [{}, null]; },
      async read(_i: string, key: string) { const v = files.get(key); return v === undefined ? [null, new Error('404')] : [{ data: JSON.parse(v) }, null]; },
      async delete() { return [{}, null]; }, async removeSession() { return [{}, null]; },
    };
    const a = await new filesMod(pf).authStateProvider('inst3');
    await a.state.keys.set({ 'app-state-sync-key': { [id]: k } });
    const b = await new filesMod(pf).authStateProvider('inst3');
    return (await b.state.keys.get('app-state-sync-key', [id]))[id];
  });
  void BufferJSON; void initAuthCreds;
  if (failures.length) throw new Error(`${failures.length} de 3 proveedores fallan`);
}
main().then(() => { fs.rmSync(TMP, { recursive: true, force: true }); console.log('TODOS OK'); }).catch((e) => { console.error('FALLO:', e.message); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(1); });
