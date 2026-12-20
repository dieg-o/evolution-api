/**
 * conectaia — «leído» en GRUPOS (TD-INBOX-PHONE-READ-003).
 *
 * En un grupo Baileys 7.0.0-rc.9 NO emite `messages.update` para un recibo de lectura: emite `message-receipt.update`
 * (lib/Socket/messages-recv.js, handleReceipt: `isJidGroup(remoteJid)` → `message-receipt.update` con
 * `receipt.userJid` = participante y `readTimestamp`). Evolution sólo lo usaba para su propia base
 * (updateMessagesReadedByTimestamp), así que ConectaIA nunca se enteraba de que el grupo se había leído en el teléfono.
 *
 * Aquí cada recibo de LECTURA de un grupo se reenvía por el webhook MESSAGES_UPDATE con la misma forma plana que ya usa
 * ese webhook (keyId, remoteJid, fromMe, participant, status, instanceId), más `conectaiaReceipt: 'group'` y quién leyó
 * (`readerJid`). ConectaIA lo aplica SÓLO si el mensaje es ENTRANTE (un recibo de un mensaje que no mandaste sólo puede
 * venir de otro dispositivo tuyo); si es un mensaje tuyo leído por otro participante, lo ignora (no cambia los ticks).
 * Los «entregado» se descartan. Sin cambios en la base de Evolution.
 */
export interface GroupReadReceiptEntry {
  keyId: string;
  remoteJid: string;
  fromMe: boolean;
  participant: string | null;
  status: 'READ';
  instanceId: string;
  conectaiaReceipt: 'group';
  readerJid: string | null;
  readTimestamp: number;
}

type ReceiptLike =
  | {
      key?: {
        id?: string | null;
        remoteJid?: string | null;
        fromMe?: boolean | null;
        participant?: string | null;
      } | null;
      receipt?: { userJid?: string | null; readTimestamp?: number | Long | null } | null;
    }
  | null
  | undefined;

// `Long` de protobufjs: sólo nos importa que tenga toNumber().
type Long = { toNumber(): number };

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof (v as Long).toNumber === 'function') {
    const n = (v as Long).toNumber();
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function groupReadReceiptEntries(
  updates: ReadonlyArray<ReceiptLike>,
  instanceId: string,
): GroupReadReceiptEntry[] {
  const out: GroupReadReceiptEntry[] = [];
  const seen = new Set<string>();
  for (const u of updates ?? []) {
    const key = u?.key;
    const remoteJid = typeof key?.remoteJid === 'string' ? key.remoteJid : '';
    const keyId = typeof key?.id === 'string' ? key.id : '';
    if (!keyId || !remoteJid.endsWith('@g.us')) continue;
    const readTimestamp = toNumber(u?.receipt?.readTimestamp);
    if (readTimestamp === null || readTimestamp <= 0) continue; // sólo lectura, no «entregado»
    const dedupe = `${remoteJid}|${keyId}|${u?.receipt?.userJid ?? ''}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push({
      keyId,
      remoteJid,
      fromMe: key?.fromMe === true,
      participant: typeof key?.participant === 'string' ? key.participant : null,
      status: 'READ',
      instanceId,
      conectaiaReceipt: 'group',
      readerJid: typeof u?.receipt?.userJid === 'string' ? u.receipt.userJid : null,
      readTimestamp,
    });
  }
  return out;
}
