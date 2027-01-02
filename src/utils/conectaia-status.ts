/**
 * conectaia (TD-WA-STATUS-001) — estados de WhatsApp (`status@broadcast`) hacia ConectaIA.
 *
 * Interruptor: el ajuste `readStatus` de la instancia. Apagado (como nacen todas), Baileys sigue descartando los estados igual que
 * siempre. Encendido, cada estado sale por MESSAGES_UPSERT y nada más: no se guarda en la base de Evolution, no crea chat ni contacto,
 * no pasa por los bots y NUNCA se marca como visto (`readMessages`), aunque la instancia tenga `readMessages` encendido.
 *
 * Sólo se dejan pasar los estados: un mensaje de una lista de difusión (`<id>@broadcast`) se sigue descartando como antes.
 *
 * Sin dependencias de Baileys en tiempo de ejecución, para poder probarlo sin instalar nada.
 */

export const STATUS_JID = 'status@broadcast';

const DAY_SECONDS = 24 * 60 * 60;
/** `proto.Message.ProtocolMessage.Type.REVOKE` en Baileys 7.0.0-rc.9. */
const PROTOCOL_REVOKE = 0;
const MEDIA = ['imageMessage', 'videoMessage', 'audioMessage'] as const;
const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'] as const;

export const isConectaiaStatusJid = (jid: unknown): boolean => jid === STATUS_JID;

/** Para `shouldIgnoreJid`: de todo lo `@broadcast`, sólo los estados y sólo con el interruptor encendido. */
export function ignoresConectaiaBroadcast(jid: unknown, statusEnabled: boolean | undefined): boolean {
  if (typeof jid !== 'string' || !jid.endsWith('@broadcast')) return false;
  return !(statusEnabled === true && isConectaiaStatusJid(jid));
}

const toNumber = (v: unknown): number => {
  if (v && typeof v === 'object' && typeof (v as { toNumber?: unknown }).toNumber === 'function') {
    return (v as { toNumber: () => number }).toNumber();
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export type ConectaiaStatusStyle = { backgroundArgb?: number; textArgb?: number; font?: number };

/**
 * El estado listo para `prepareMessage`, o `null` si no hay nada que mandar (sin descifrar, vencido, una reacción, un tipo que no se
 * muestra). `style` va aparte porque `prepareMessage` cambia `extendedTextMessage` por `conversation` y pierde los colores.
 */
export function conectaiaStatusOf(
  received: any,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): { message: any; style: ConectaiaStatusStyle | null } | null {
  if (!received?.key?.id || !isConectaiaStatusJid(received.key.remoteJid) || !received.message) return null;

  let content = received.message;
  for (let depth = 0; depth < 3; depth++) {
    const wrapper = WRAPPERS.find((k) => content?.[k]?.message);
    if (!wrapper) break;
    content = content[wrapper].message;
  }

  const wrap = (message: Record<string, unknown>) => ({ ...received, message });

  // El autor borró el estado: viaja sólo el id, para que deje de mostrarse.
  const protocol = content.protocolMessage;
  if (protocol) {
    if (toNumber(protocol.type) !== PROTOCOL_REVOKE || !protocol.key?.id) return null;
    return { message: wrap({ protocolMessage: { type: PROTOCOL_REVOKE, key: { id: protocol.key.id } } }), style: null };
  }

  const timestamp = toNumber(received.messageTimestamp);
  if (timestamp > 0 && nowSeconds - timestamp >= DAY_SECONDS) return null;

  const media = MEDIA.find((k) => content[k]);
  if (media) return { message: wrap({ [media]: content[media] }), style: null };

  const ext = content.extendedTextMessage;
  const text = ext?.text ?? content.conversation;
  if (typeof text !== 'string' || !text.trim()) return null;
  const style: ConectaiaStatusStyle = {};
  for (const k of ['backgroundArgb', 'textArgb', 'font'] as const) {
    if (typeof ext?.[k] === 'number') style[k] = ext[k];
  }
  return { message: wrap({ conversation: text }), style: Object.keys(style).length > 0 ? style : null };
}
