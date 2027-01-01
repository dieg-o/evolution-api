/**
 * conectaia (TD-EVO-SECRET-EDIT-001) — ediciones de mensajes que llegan CIFRADAS.
 *
 * WhatsApp ya no manda la edición como texto: llega un `secretEncryptedMessage` (secretEncType MESSAGE_EDIT) que
 * apunta al original y va cifrado con el secreto que venía en ESE mensaje (`messageContextInfo.messageSecret`).
 * Baileys 7.0.0-rc.9 no lo abre, así que la edición se perdía. Medido el 2026-12-27: 163 desde junio, ninguna
 * aplicada; con el secreto guardado, 25 de 25 se abren.
 *
 * Clave: HKDF-SHA256(secreto, sal vacía, idOriginal + autorOriginal + autorEdición + "Message Edit", 32) y AES-256-GCM sin datos
 * adicionales. Como sólo el autor puede editar, ambos autores son el mismo: el que mandó la edición. Si no lo es, el sello de GCM no calza y
 * se descarta (nadie puede editar un mensaje ajeno).
 */
import { createDecipheriv, hkdfSync } from 'crypto';

const MESSAGE_EDIT = 2;
const TAG_LENGTH = 16;

/** Bytes tal como llegan en vivo (Uint8Array) o como quedan en la base (base64, Buffer serializado u objeto por índices). */
export function toBytes(v: unknown): Buffer | null {
  if (typeof v === 'string') return v ? Buffer.from(v, 'base64') : null;
  if (v instanceof Uint8Array) return Buffer.from(v);
  if (!v || typeof v !== 'object') return null;
  const data = (v as { data?: unknown }).data;
  const list = Array.isArray(data) ? data : Object.values(v);
  return list.length > 0 && list.every((n) => typeof n === 'number') ? Buffer.from(list as number[]) : null;
}

/** `56911111111:12@lid` → `56911111111@lid` (sin el número de dispositivo). */
const bareJid = (jid: string) => jid.replace(/[:_]\d+(?=@)/, '');

interface EditKey {
  remoteJid?: string | null;
  remoteJidAlt?: string | null;
  participant?: string | null;
  participantAlt?: string | null;
  fromMe?: boolean | null;
}

/** Identidades posibles de quien mandó la edición, en el orden en que se prueban. */
export function editorJids(key: EditKey, own: { id?: string | null; lid?: string | null }): string[] {
  const list = key.fromMe
    ? [own.lid, own.id, key.participant, key.participantAlt]
    : [key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt];
  return [
    ...new Set(
      list.filter((j): j is string => !!j && (j.endsWith('@lid') || j.endsWith('@s.whatsapp.net'))).map(bareJid),
    ),
  ];
}

export interface SecretEdit {
  targetId: string;
  encPayload: Buffer;
  encIv: Buffer;
}

/** La edición cifrada de este mensaje, o null si no es una. */
export function secretEditOf(message: any): SecretEdit | null {
  const enc = message?.secretEncryptedMessage;
  if (!enc || (enc.secretEncType !== MESSAGE_EDIT && enc.secretEncType !== 'MESSAGE_EDIT')) return null;
  const targetId = enc.targetMessageKey?.id;
  const encPayload = toBytes(enc.encPayload);
  const encIv = toBytes(enc.encIv);
  return targetId && encPayload && encPayload.length > TAG_LENGTH && encIv ? { targetId, encPayload, encIv } : null;
}

/** Bytes del `proto.Message` con la edición, o null si ninguna identidad calza. */
export function openSecretEdit(edit: SecretEdit, secret: unknown, jids: string[]): Buffer | null {
  const base = toBytes(secret);
  if (!base) return null;
  for (const jid of jids) {
    try {
      const key = Buffer.from(
        hkdfSync('sha256', base, Buffer.alloc(0), Buffer.from(`${edit.targetId}${jid}${jid}Message Edit`), 32),
      );
      const decipher = createDecipheriv('aes-256-gcm', key, edit.encIv);
      decipher.setAuthTag(edit.encPayload.subarray(-TAG_LENGTH));
      return Buffer.concat([decipher.update(edit.encPayload.subarray(0, -TAG_LENGTH)), decipher.final()]);
    } catch {
      // no era esta identidad
    }
  }
  return null;
}

/** El contenido final no trae el secreto del original: se conserva para poder abrir la edición siguiente. */
export function keepMessageSecret<T>(edited: T, original: any): T {
  const info = original?.messageContextInfo;
  const has = (edited as any)?.messageContextInfo?.messageSecret;
  if (!edited || typeof edited !== 'object' || !info?.messageSecret || has) return edited;
  const messageContextInfo = { ...info, ...(edited as any).messageContextInfo, messageSecret: info.messageSecret };
  return { ...edited, messageContextInfo };
}
