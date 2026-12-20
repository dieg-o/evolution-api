/**
 * conectaia (TD-INBOX-ARCHIVE-SYNC-001) — chats archivados en el teléfono → ConectaIA.
 *
 * 1) En vivo: Baileys emite `chats.update { id, archived }` desde el app-state (`archiveChatAction`, colección
 *    `regular_low`, lib/Utils/chat-utils.js) cuando se archiva o desarchiva en otro dispositivo. Hasta ahora el filtro
 *    de CHATS_UPDATE (conectaia-chat-read-state.ts) lo descartaba. Ahora viaja como `{ remoteJid, instanceId, archived }`.
 *    `archived: false` que llega junto a un mensaje nuevo (lib/Utils/process-message.js, ajuste «desarchivar al recibir
 *    mensajes») NO se reenvía: sería un webhook por cada mensaje, y ConectaIA mantiene los chats archivados.
 *
 * 2) Lo que ya estaba archivado antes de esta versión no vuelve a llegar solo: `importArchivedChatStates` pide al servidor
 *    de WhatsApp la foto completa de `regular_low` (la misma petición que `resyncAppState` desde cero) y lee sólo las
 *    mutaciones `archive`. SÓLO LECTURA: no guarda la versión del app-state ni emite eventos de Baileys (así no se
 *    repiten los «leído» ni los fijados de la foto, que en un sync no inicial marcarían leído todo el inbox).
 */

export interface ChatArchiveStateEntry {
  remoteJid: string;
  instanceId: string;
  archived: boolean;
  /** 'import' = foto completa pedida a propósito; sin campo = cambio en vivo */
  source?: 'import';
}

type ChatUpdateLike =
  | {
      id?: string | null;
      archived?: boolean | null;
      messages?: unknown;
      conversationTimestamp?: unknown;
    }
  | null
  | undefined;

const isChatJid = (jid: unknown): jid is string =>
  typeof jid === 'string' &&
  jid.length > 0 &&
  jid.includes('@') &&
  !jid.endsWith('@broadcast') &&
  !jid.endsWith('@newsletter');

export function chatArchiveStateEntries(
  chats: ReadonlyArray<ChatUpdateLike>,
  instanceId: string,
): ChatArchiveStateEntry[] {
  const out: ChatArchiveStateEntry[] = [];
  for (const chat of chats ?? []) {
    if (!chat || !isChatJid(chat.id)) continue;
    if (typeof chat.archived !== 'boolean') continue;
    // Desarchivado automático por mensaje nuevo (process-message.js): trae `messages` / `conversationTimestamp`.
    if (chat.archived === false && (chat.messages !== undefined || chat.conversationTimestamp != null)) continue;
    out.push({ remoteJid: chat.id, instanceId, archived: chat.archived });
  }
  return out;
}

type MutationLike =
  | {
      index?: unknown;
      syncAction?: { value?: { archiveChatAction?: { archived?: boolean | null } | null } | null } | null;
    }
  | null
  | undefined;

/** jid → archivado, desde las mutaciones decodificadas del app-state (índice ["archive", jid]). */
export function archiveStatesFromMutations(mutations: Iterable<MutationLike>): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const m of mutations ?? []) {
    const index = m?.index;
    if (!Array.isArray(index) || index[0] !== 'archive' || !isChatJid(index[1])) continue;
    const action = m?.syncAction?.value?.archiveChatAction;
    if (!action) continue;
    out.set(index[1], action.archived === true);
  }
  return out;
}

type LTHashState = { version: number; hash: Buffer; indexValueMap: Record<string, unknown> };
type DecodedCollection = { patches: unknown[]; hasMorePatches: boolean; snapshot?: unknown };
type DecodeResult = { state: LTHashState; mutationMap: Record<string, MutationLike> };

export interface ArchiveImportDeps {
  /** IQ `w:sync:app:state` para `regular_low` desde `version` (con foto si `snapshot`) */
  queryCollection(version: number, snapshot: boolean): Promise<unknown>;
  extract(result: unknown): Promise<Record<string, DecodedCollection>>;
  decodeSnapshot(snapshot: unknown): Promise<DecodeResult>;
  decodePatches(patches: unknown[], state: LTHashState): Promise<DecodeResult>;
}

export interface ArchiveImportResult {
  archived: string[];
  unarchived: string[];
  version: number;
  /** false si los parches posteriores a la foto no se pudieron leer: se usa sólo la foto */
  patchesApplied: boolean;
}

const COLLECTION = 'regular_low';
const MAX_ROUNDS = 20;

export async function importArchivedChatStates(deps: ArchiveImportDeps): Promise<ArchiveImportResult> {
  const mutations: Record<string, MutationLike> = {};
  let state: LTHashState | null = null;
  let patchesApplied = true;

  let decoded = (await deps.extract(await deps.queryCollection(0, true)))[COLLECTION];
  if (!decoded?.snapshot) throw new Error('app-state snapshot not returned');
  const snap = await deps.decodeSnapshot(decoded.snapshot);
  state = snap.state;
  Object.assign(mutations, snap.mutationMap);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (decoded?.patches?.length) {
      try {
        const res = await deps.decodePatches(decoded.patches, state);
        state = res.state;
        Object.assign(mutations, res.mutationMap);
      } catch {
        patchesApplied = false;
        break;
      }
    }
    if (!decoded?.hasMorePatches) break;
    decoded = (await deps.extract(await deps.queryCollection(state.version, false)))[COLLECTION];
  }

  const states = archiveStatesFromMutations(Object.values(mutations));
  const archived: string[] = [];
  const unarchived: string[] = [];
  for (const [jid, isArchived] of states) (isArchived ? archived : unarchived).push(jid);
  return { archived, unarchived, version: state.version, patchesApplied };
}

export function archiveImportEntries(result: ArchiveImportResult, instanceId: string): ChatArchiveStateEntry[] {
  return [
    ...result.archived.map((remoteJid) => ({ remoteJid, instanceId, archived: true, source: 'import' as const })),
    ...result.unarchived.map((remoteJid) => ({ remoteJid, instanceId, archived: false, source: 'import' as const })),
  ];
}
