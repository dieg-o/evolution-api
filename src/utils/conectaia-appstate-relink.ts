/**
 * conectaia (TD-EVO-APPSTATE-RELINK-001) — agenda y archivados que dejaban de llegar tras volver a vincular con QR.
 *
 * Con Redis encendido las credenciales viven en la base y las claves de la sesión en un hash de Redis. Al desvincularse, Evolution borraba
 * las credenciales pero no ese hash (sólo lo hace con SAVE_INSTANCES), así que la vinculación nueva heredaba `app-state-sync-version` de la
 * anterior. WhatsApp reinicia esas versiones al vincular: pedir «cambios desde la v99» cuando va en la v3 responde «al día», y ningún cambio
 * de agenda ni de archivados volvía a entrar.
 *
 *  - `startCleanSession`: credenciales nuevas ⇒ se borra lo que quedó de la sesión anterior y se deja la marca de «limpia».
 *  - `repairInheritedAppState`: sesión vinculada antes de este arreglo (sin marca) ⇒ una sola vez se releen desde cero agenda y archivados.
 */
export const CLEAN_SESSION_FIELD = 'conectaia-appstate-clean';

/** Sólo agenda y chats (archivar/leer/fijar). `regular_high` se deja fuera: releerla repetiría «eliminar para mí» de mensajes viejos. */
export const REPAIR_COLLECTIONS = ['critical_unblock_low', 'regular_low'] as const;

interface HashCache {
  hGet(key: string, field: string): Promise<any>;
  hSet(key: string, field: string, value: any): Promise<any>;
  delete(key: string): Promise<any>;
}

/**
 * `readStoredSession` tiene que FALLAR si la base no responde: sin la certeza de que no hay sesión guardada no se borra nada, porque
 * perder las claves de una sesión viva la deja sin poder leer mensajes.
 */
export async function startCleanSession(
  cache: HashCache,
  sessionId: string,
  readStoredSession: () => Promise<unknown>,
): Promise<boolean> {
  try {
    if (await readStoredSession()) return false;
  } catch {
    return false;
  }
  await cache.delete(sessionId);
  await cache.hSet(sessionId, CLEAN_SESSION_FIELD, true);
  return true;
}

export interface RepairDeps {
  cache: Pick<HashCache, 'hGet' | 'hSet'>;
  sessionId: string;
  setKeys(data: any): Promise<unknown> | unknown;
  resync(collections: string[], isInitialSync: boolean): Promise<unknown>;
}

export async function repairInheritedAppState(deps: RepairDeps): Promise<boolean> {
  if (await deps.cache.hGet(deps.sessionId, CLEAN_SESSION_FIELD)) return false;
  const versions = Object.fromEntries(REPAIR_COLLECTIONS.map((name) => [name, null]));
  await deps.setKeys({ 'app-state-sync-version': versions });
  // isInitialSync=true: como en una vinculación nueva, los chats leídos no se vuelven a anunciar.
  await deps.resync([...REPAIR_COLLECTIONS], true);
  await deps.cache.hSet(deps.sessionId, CLEAN_SESSION_FIELD, true);
  return true;
}
