/**
 * conectaia (TD-EVO-HISTORY-REVOKE-001) — en el historial que manda el teléfono al vincular, un mensaje eliminado
 * para todos viene SIN contenido y con `messageStubType: REVOKE`. Evolution descartaba todo lo que no traía
 * `message`, así que ConectaIA no sabía que ahí hubo un mensaje. Se guarda como `protocolMessage` REVOKE que apunta a
 * su propio id: la misma forma que tiene un eliminado, sin texto.
 */
const REVOKE_STUB = 1; // proto.WebMessageInfo.StubType.REVOKE

interface HistoryMessage {
  key?: { id?: string | null } | null;
  message?: unknown;
  messageStubType?: number | string | null;
}

export function withRevokedHistoryContent<T extends HistoryMessage>(m: T): T {
  if (m.message || !m.key?.id) return m;
  if (m.messageStubType !== REVOKE_STUB && m.messageStubType !== 'REVOKE') return m;
  return { ...m, message: { protocolMessage: { type: 0, key: { id: m.key.id } } } };
}

/** ¿Este mensaje del historial es un eliminado para todos? (aún sin contenido o ya con el aviso de `withRevokedHistoryContent`) */
export function isHistoryRevoke(m: HistoryMessage): boolean {
  const pm = (m.message as { protocolMessage?: { type?: unknown; key?: { id?: unknown } } } | null | undefined)
    ?.protocolMessage;
  return !!pm && !!m.key?.id && (pm.type === 0 || pm.type === 'REVOKE') && pm.key?.id === m.key.id;
}
