/**
 * conectaia (TD-EVO-HISTORY-UNREAD-001) — cuántos mensajes sin leer tenía cada chat en el teléfono al vincular. El
 * historial lo trae en `unreadCount` y Evolution lo descartaba, así que ConectaIA mostraba esos chats como leídos.
 * Van por CHATS_UPDATE como `{ remoteJid, instanceId, unread }`: otra clave que `unreadCount` (0 = leído, -1 =
 * marcado como no leído), para no confundirlos.
 */
export interface HistoryUnreadEntry {
  remoteJid: string;
  instanceId: string;
  unread: number;
}

export function historyUnreadEntries(
  chats: ReadonlyArray<
    { id?: string | null; unreadCount?: number | null; markedAsUnread?: boolean | null } | null | undefined
  >,
  instanceId: string,
): HistoryUnreadEntry[] {
  const out: HistoryUnreadEntry[] = [];
  for (const chat of chats ?? []) {
    if (!chat || typeof chat.id !== 'string' || chat.id.length === 0) continue;
    const count = Number(chat.unreadCount ?? 0);
    const unread = Number.isInteger(count) && count > 0 ? count : chat.markedAsUnread ? 1 : 0;
    if (unread > 0) out.push({ remoteJid: chat.id, instanceId, unread });
  }
  return out;
}
