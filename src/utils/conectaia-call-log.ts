/**
 * conectaia (TD-EVO-CALL-LOG-001) — llamadas hechas desde el teléfono → ConectaIA.
 *
 * WhatsApp sólo manda el nodo `<call>` por las llamadas entrantes. Las que uno hace llegan cuando terminan, como mutación `call_log`
 * (`callLogAction.callLogRecord`) de la colección `regular` del app-state. Baileys rc.9 la descartaba («unprocessable update»); el parche de
 * chat-utils.js la emite como `conectaia.call-log` y de aquí sale el webhook `CALL` con `{ callLog: [...] }`.
 *
 * Lo que no está documentado y por eso se lee con cuidado:
 *  - `isIncoming` no es de fiar solo (hay registros de perdidas entrantes con `false`, tulir/whatsmeow#1280): manda quién creó la llamada.
 *  - `startTime` se ha visto en segundos y en milisegundos.
 *  - el índice sólo se usa para hallar a la otra persona si el registro no la trae.
 * Sólo llamadas de a dos: las grupales y los enlaces de llamada no tienen un chat donde ir. Nunca se registran números ni nombres en el log.
 */
export const CALL_LOG_EVENT = 'conectaia.call-log';

/** Al vincular (o al releer) llega el registro completo del teléfono: más viejo que esto no se manda. */
export const CALL_LOG_MAX_AGE_SECS = 90 * 24 * 60 * 60;
export const CALL_LOG_BATCH = 50;

export interface CallLogEntry {
  id: string;
  /** la otra persona, tal como la nombra WhatsApp (teléfono o @lid) */
  remoteJid: string;
  remoteJidAlt?: string;
  /** segundos desde 1970 */
  startedAt: number;
  durationSecs: number | null;
  isVideo: boolean | null;
  outcome: 'answered' | 'no_answer' | null;
}

export type CallLogSkip = 'incoming' | 'group' | 'incomplete' | 'unfinished' | 'old';

type LongLike = { toNumber(): number };
type RecordLike = {
  callResult?: number | null;
  duration?: number | LongLike | null;
  startTime?: number | LongLike | null;
  isIncoming?: boolean | null;
  isVideo?: boolean | null;
  isCallLink?: boolean | null;
  callId?: string | null;
  callCreatorJid?: string | null;
  groupJid?: string | null;
  participants?: ({ userJid?: string | null } | null)[] | null;
};
export interface CallLogMutation {
  index?: unknown;
  record?: RecordLike | null;
}

// proto CallLogRecord.CallResult
const CONNECTED = 0;
const NO_ANSWER = new Set([
  1 /* REJECTED */, 2 /* CANCELLED */, 4 /* MISSED */, 6 /* UNAVAILABLE */, 9 /* ABANDONED */,
]);
const UNFINISHED = new Set([5 /* INVALID */, 7 /* UPCOMING */, 10 /* ONGOING */]);

const num = (v: number | LongLike | null | undefined): number => {
  const n = typeof v === 'number' ? v : typeof v?.toNumber === 'function' ? v.toNumber() : NaN;
  return Number.isFinite(n) ? n : 0;
};

/** `569…:12@s.whatsapp.net` → `569…@s.whatsapp.net`; null si no es una persona. */
function personJid(jid: unknown): string | null {
  if (typeof jid !== 'string') return null;
  const [user, server] = jid.split('@');
  const id = user?.split(':')[0].split('_')[0];
  return id && /^\d+$/.test(id) && (server === 's.whatsapp.net' || server === 'lid') ? `${id}@${server}` : null;
}

export function callLogEntry(
  mutation: CallLogMutation,
  me: { id?: string | null; lid?: string | null },
  nowSecs: number,
): CallLogEntry | CallLogSkip {
  const r = mutation?.record;
  const id = r?.callId?.trim();
  if (!r || !id) return 'incomplete';

  const mine = new Set([personJid(me.id), personJid(me.lid)].filter(Boolean));
  const creator = personJid(r.callCreatorJid);
  if (creator ? !mine.has(creator) : r.isIncoming !== false) return 'incoming';
  if (r.groupJid || r.isCallLink) return 'group';

  const others = (jids: unknown[]) => [
    ...new Set(jids.map(personJid).filter((j): j is string => j !== null && !mine.has(j))),
  ];
  let peers = others((r.participants ?? []).map((p) => p?.userJid));
  if (peers.length === 0) peers = others(Array.isArray(mutation.index) ? mutation.index.slice(1) : []);
  if (peers.length > 1) return 'group';
  if (peers.length === 0) return 'incomplete';

  if (r.callResult != null && UNFINISHED.has(r.callResult)) return 'unfinished';
  const rawStart = num(r.startTime);
  const startedAt = Math.floor(rawStart > 1e11 ? rawStart / 1000 : rawStart);
  if (startedAt <= 0) return 'incomplete';
  if (nowSecs - startedAt > CALL_LOG_MAX_AGE_SECS) return 'old';

  const duration = Math.round(num(r.duration));
  return {
    id,
    remoteJid: peers[0],
    startedAt,
    durationSecs: duration > 0 ? duration : null,
    isVideo: typeof r.isVideo === 'boolean' ? r.isVideo : null,
    outcome:
      r.callResult === CONNECTED || duration > 0
        ? 'answered'
        : r.callResult != null && NO_ANSWER.has(r.callResult)
          ? 'no_answer'
          : null,
  };
}

/** Qué forma tenía lo que llegó, para el log: tipos, nunca números. */
export function callLogShape(m: CallLogMutation): string {
  const kind = (v: unknown) =>
    typeof v !== 'string'
      ? typeof v
      : v.endsWith('@lid')
        ? 'lid'
        : v.endsWith('@s.whatsapp.net')
          ? 'pn'
          : v.length < 3
            ? v
            : 'id';
  const index = Array.isArray(m?.index) ? m.index.slice(1).map(kind).join(',') : 'none';
  const r = m?.record;
  return `index=${index} creator=${kind(r?.callCreatorJid ?? undefined)} participants=${r?.participants?.length ?? 0} incoming=${r?.isIncoming ?? null} result=${r?.callResult ?? null} startDigits=${String(num(r?.startTime)).length}`;
}
