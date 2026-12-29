/**
 * conectaia — «leído» desde ConectaIA en GRUPOS (TD-INBOX-GROUP-READ-OUT-001).
 *
 * En un grupo el recibo de lectura tiene que decir de quién es el mensaje: Baileys 7.0.0-rc.9 arma un `<receipt>` por
 * autor con `key.participant` (lib/Utils/messages.js, aggregateMessageKeysNotFromMe; lib/Socket/messages-send.js,
 * sendReceipt) y, si no viene, lo manda sin `participant`. markMessageAsRead rearmaba la key sólo con remoteJid, fromMe
 * e id: el autor que manda ConectaIA se perdía y el grupo seguía «sin leer» en el teléfono y en WhatsApp Web, aunque la
 * llamada respondía éxito.
 *
 * Pasan grupos, chats con teléfono y chats que WhatsApp identifica sólo por `@lid`. Estos últimos se descartaban en
 * silencio (y la llamada respondía éxito), así que tampoco quedaban leídos en el teléfono.
 */
export interface ReadKey {
  id: string;
  fromMe: boolean;
  remoteJid: string;
  participant?: string;
}

const isGroup = (jid: unknown): boolean => typeof jid === 'string' && jid.endsWith('@g.us');
const isDirect = (jid: unknown): boolean =>
  typeof jid === 'string' && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));

export function readReceiptKeys(messages: ReadonlyArray<ReadKey>): ReadKey[] {
  const keys: ReadKey[] = [];
  for (const { id, fromMe, remoteJid, participant } of messages) {
    if (!isGroup(remoteJid) && !isDirect(remoteJid)) continue;
    const key: ReadKey = { remoteJid, fromMe, id };
    if (isGroup(remoteJid) && typeof participant === 'string' && participant) key.participant = participant;
    keys.push(key);
  }
  return keys;
}
