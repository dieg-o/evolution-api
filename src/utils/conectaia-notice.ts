/**
 * conectaia (TD-WA-NOTICES-001) — avisos de un chat individual que antes no llegaban nunca a ConectaIA.
 *
 * 1. Mensaje «no disponible» de una cuenta de empresa con «servicio seguro de Meta» (`hosted`) o descartado por quien
 *    lo envía (`sender_drop`). El parche de Baileys (v2.3.7-conectaia.12) ya no lo descarta: lo deja pasar como stub
 *    sin `message` con `messageStubParameters = ['Message absent from node', <motivo>]`, porque el teléfono no lo va a
 *    reenviar. Sin este aviso Evolution lo ignoraba y el chat nunca existía en ConectaIA.
 * 2. Cambio de mensajes temporales (`protocolMessage` EPHEMERAL_SETTING). Evolution lo trataba como una edición y lo
 *    mandaba como `messages.edited`; un chat cuyo único movimiento era ese aviso tampoco existía.
 *
 * El aviso viaja como un `messages.upsert` con `message.conectaiaNoticeMessage`; ConectaIA lo convierte en un mensaje
 * del sistema (sin auto-respuestas ni IA). No se guarda en la base de Evolution. Grupos, estados y canales quedan fuera.
 *
 * Sin dependencias de Baileys en tiempo de ejecución, para poder probarlo sin instalar nada.
 */

export const CONECTAIA_NOTICE_KEY = 'conectaiaNoticeMessage';

/** `proto.Message.ProtocolMessage.Type.EPHEMERAL_SETTING` en Baileys 7.0.0-rc.9. */
export const PROTOCOL_EPHEMERAL_SETTING = 3;

/** `NO_MESSAGE_FOUND_ERROR_TEXT` de Baileys. */
const NO_MESSAGE_FOUND = 'Message absent from node';

export type ConectaiaNotice =
  | { kind: 'unavailable'; reason: 'hosted' | 'sender_drop' }
  | { kind: 'ephemeral'; expiration: number };

const toNumber = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object' && typeof (v as { toNumber?: unknown }).toNumber === 'function') {
    const n = (v as { toNumber: () => number }).toNumber();
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Sólo chats individuales: nada de grupos, estados, listas de difusión ni canales. */
export function isIndividualChatJid(jid: unknown): boolean {
  if (typeof jid !== 'string' || !jid.includes('@')) return false;
  return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid') || jid.endsWith('@c.us');
}

/** El aviso que corresponde a un `messages.upsert` de Baileys, o `null` si es un mensaje normal (o no aplica). */
export function conectaiaNoticeOf(received: any, type: string): ConectaiaNotice | null {
  if (type !== 'notify' && type !== 'append') return null;
  if (!received?.key?.id || !isIndividualChatJid(received.key.remoteJid)) return null;

  const params: unknown[] = Array.isArray(received.messageStubParameters) ? received.messageStubParameters : [];
  if (!received.message && params[0] === NO_MESSAGE_FOUND && (params[1] === 'hosted' || params[1] === 'sender_drop')) {
    return { kind: 'unavailable', reason: params[1] };
  }

  // En un chat que ya tiene mensajes temporales, el aviso puede venir envuelto en `ephemeralMessage`.
  const protocol = received.message?.protocolMessage ?? received.message?.ephemeralMessage?.message?.protocolMessage;
  if (protocol && toNumber(protocol.type) === PROTOCOL_EPHEMERAL_SETTING && !received.message?.editedMessage) {
    return { kind: 'ephemeral', expiration: Math.max(0, Math.floor(toNumber(protocol.ephemeralExpiration))) };
  }

  return null;
}

/** El mismo mensaje de Baileys con el aviso en lugar del contenido, listo para `prepareMessage`. */
export function withConectaiaNotice<T extends Record<string, any>>(received: T, notice: ConectaiaNotice): T {
  return { ...received, message: { [CONECTAIA_NOTICE_KEY]: notice } };
}
