/**
 * conectaia — estado de lectura de un chat sincronizado desde OTRO dispositivo del mismo número.
 *
 * Baileys lo emite como `chats.update` desde el app-state (`markChatAsReadAction`, lib/Utils/chat-utils.js):
 * `unreadCount` 0 = leído, -1 = marcado como no leído, null = el «leído» del sync inicial (no es un cambio). Los
 * positivos que también viajan en `chats.update` son incrementos por mensaje nuevo (lib/Utils/process-message.js).
 *
 * El webhook CHATS_UPDATE de este fork lleva SÓLO esos dos estados (0 / -1): ConectaIA los aplica al inbox (chat leído
 * en el celular → leído en ConectaIA; «marcar como no leído» → no leído). El resto era un webhook por cada mensaje que
 * nadie usaba. Sin cambios en la base de Evolution.
 */
export interface ChatReadStateEntry {
  remoteJid: string;
  instanceId: string;
  unreadCount: 0 | -1;
}

export function chatReadStateEntries(
  chats: ReadonlyArray<{ id?: string | null; unreadCount?: number | null } | null | undefined>,
  instanceId: string,
): ChatReadStateEntry[] {
  const out: ChatReadStateEntry[] = [];
  for (const chat of chats ?? []) {
    if (!chat || typeof chat.id !== 'string' || chat.id.length === 0) continue;
    if (chat.unreadCount !== 0 && chat.unreadCount !== -1) continue;
    out.push({ remoteJid: chat.id, instanceId, unreadCount: chat.unreadCount });
  }
  return out;
}
