/**
 * conectaia — «entregado» / «leído» que llega ANTES de que Evolution guarde el mensaje (TD-EVO-EARLY-RECEIPT-001).
 *
 * `sendMessageWithTyping` envía y recién después hace `message.create`. Si el destinatario tiene el chat abierto, WhatsApp
 * devuelve los recibos en décimas de segundo; con la base lenta llegan antes que la fila, `messages.update` no la encuentra
 * («Original message not found for update. Skipping») y los descarta. WhatsApp no los repite: el mensaje quedaba con un
 * solo tick para siempre.
 *
 * ConectaIA guarda los recibos adelantados y los aplica al crear su mensaje (pending_status_updates), así que basta con
 * reenviar el webhook. Sólo para mensajes PROPIOS en chats directos y sólo «entregado», «leído» o «reproducido»: en
 * grupos los recibos van por otro evento, y un recibo de un entrante desconocido conserva el comportamiento de siempre.
 */
const DIRECT_JID = /^\d+@(s\.whatsapp\.net|lid)$/;
const FORWARDED_STATUSES = new Set(['DELIVERY_ACK', 'READ', 'PLAYED']);

export function shouldForwardEarlyReceipt(
  key: { id?: string | null; remoteJid?: string | null; fromMe?: boolean | null } | null | undefined,
  statusName: string | null | undefined,
): boolean {
  return (
    key?.fromMe === true &&
    typeof key.id === 'string' &&
    key.id.length > 0 &&
    typeof key.remoteJid === 'string' &&
    DIRECT_JID.test(key.remoteJid) &&
    typeof statusName === 'string' &&
    FORWARDED_STATUSES.has(statusName)
  );
}
