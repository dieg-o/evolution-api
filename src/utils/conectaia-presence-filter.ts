/**
 * conectaia — filtro del webhook PRESENCE_UPDATE.
 *
 * Medido en producción (2026-12-09, 12:00–13:00 Chile): 492 avisos de presencia en una hora de un solo número, el 41 % de
 * todos los webhooks (~150 mil invocaciones/mes). Casi todo es ruido para ConectaIA:
 *  - Grupos: muchos participantes escribiendo; ConectaIA es un copiloto de chats con clientes → no se reenvían.
 *  - El mismo estado del mismo chat repetido («escribiendo», «escribiendo», …): se reenvía como máximo uno cada
 *    `windowMs`. ConectaIA apaga el «escribiendo…» a los 10 s sin refresco, así que 5 s mantiene el indicador vivo.
 * Un CAMBIO de estado (escribiendo → pausado, en línea → desconectado) pasa siempre y al instante.
 *
 * Memoria acotada: un mapa por instancia con el último estado de cada chat, que se vacía si crece demasiado.
 */
export interface PresencePayloadLike {
  id?: string | null;
  presences?: Record<string, { lastKnownPresence?: string | null } | null | undefined> | null;
}

export const PRESENCE_DEDUPE_WINDOW_MS = 5_000;
const MAX_TRACKED_CHATS = 5_000;

/** Estado resumido del chat: los `lastKnownPresence` de sus participantes, ordenados (en 1:1 es uno solo). */
function presenceState(payload: PresencePayloadLike): string {
  const states = Object.values(payload.presences ?? {})
    .map((p) => p?.lastKnownPresence ?? '')
    .sort();
  return states.join(',');
}

export class ConectaiaPresenceFilter {
  private readonly last = new Map<string, { state: string; at: number }>();

  constructor(
    private readonly windowMs: number = PRESENCE_DEDUPE_WINDOW_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** true → reenviar el webhook. */
  shouldForward(payload: PresencePayloadLike): boolean {
    const chatJid = payload?.id;
    if (typeof chatJid !== 'string' || chatJid.length === 0) return false;
    if (chatJid.endsWith('@g.us')) return false;

    const state = presenceState(payload);
    const at = this.now();
    const prev = this.last.get(chatJid);
    if (prev && prev.state === state && at - prev.at < this.windowMs) return false;

    if (this.last.size >= MAX_TRACKED_CHATS && !prev) this.last.clear();
    this.last.set(chatJid, { state, at });
    return true;
  }
}
