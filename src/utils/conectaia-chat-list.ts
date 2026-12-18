/**
 * conectaia (TD-EVO-CHAT-LIST-001): lista de chats que Evolution conoce, INCLUIDOS los que no tienen mensajes guardados.
 *
 * /chat/findChats arma la lista desde la tabla Message, así que un chat que el teléfono mandó sin historial
 * (chat vacío, sólo llamadas, mensajes que el teléfono no entrega) nunca aparece. Este endpoint lee la tabla Chat.
 * No devuelve el contenido de mensajes; sólo el jid, el nombre de perfil y fechas.
 */
export type ChatListRow = {
  remoteJid: string | null;
  pushName: string | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
  unreadMessages: number | null;
  hasMessages: boolean | null;
};

export type ChatListItem = {
  remoteJid: string;
  pushName: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  unreadMessages: number;
  hasMessages: boolean;
};

function iso(v: Date | string | null): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function isTrueParam(v: unknown): boolean {
  return v === true || v === 'true' || v === '1';
}

export function mapChatListRows(rows: ChatListRow[], opts: { onlyEmpty?: boolean } = {}): ChatListItem[] {
  const out: ChatListItem[] = [];
  const seen = new Set<string>();
  for (const r of rows ?? []) {
    const jid = typeof r?.remoteJid === 'string' ? r.remoteJid.trim() : '';
    if (!jid || !jid.includes('@') || seen.has(jid)) continue;
    const hasMessages = r.hasMessages === true;
    if (opts.onlyEmpty && hasMessages) continue;
    seen.add(jid);
    out.push({
      remoteJid: jid,
      pushName: r.pushName?.trim() || null,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
      unreadMessages: Number.isFinite(r.unreadMessages) ? Number(r.unreadMessages) : 0,
      hasMessages,
    });
  }
  return out;
}
