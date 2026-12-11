/**
 * conectaia — nombre VERIFICADO de una cuenta de empresa de WhatsApp (el que WhatsApp muestra para una empresa que no está en
 * la agenda, p. ej. «PedidosYa»).
 *
 * Baileys rc.9 sólo lo conoce si la empresa ESCRIBE (certificado `verified_name` del mensaje → `verifiedBizName`) o por un aviso
 * de privacidad de empresa en la historia. Un chat en el que sólo escribe el usuario (caso real: el chat de PedidosYa usado como
 * libreta, 394 mensajes salientes y ninguno entrante) nunca lo recibe, y Evolution guarda el número como nombre.
 *
 * WhatsApp Web lo pide con una consulta usync con el protocolo `business` (`<business><verified_name/></business>`), igual que
 * whatsmeow `GetUserInfo`/`IsOnWhatsApp`. Baileys no trae ese protocolo pero acepta protocolos propios en `USyncQuery`, así que
 * se agrega aquí sin parchear Baileys. Respuesta: `<user jid=…><business><verified_name v=… >CERT</verified_name></business></user>`,
 * donde CERT es un `VerifiedNameCertificate` cuyo `details` (otro protobuf) trae `verifiedName`.
 */
import { BinaryNode, proto } from 'baileys';

export const VERIFIED_NAME_MAX_LENGTH = 200;

/** Limpia el nombre del certificado: espacios repetidos, longitud acotada; vacío o sólo dígitos/signos → null. */
export function cleanVerifiedName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim().slice(0, VERIFIED_NAME_MAX_LENGTH);
  return /[\p{L}]/u.test(name) ? name : null;
}

/** `verifiedName` de un certificado `VerifiedNameCertificate` serializado. Nunca lanza. */
export function verifiedNameFromCertificate(raw: Uint8Array | null | undefined): string | null {
  if (!raw || !(raw instanceof Uint8Array) || raw.length === 0) return null;
  try {
    const cert = proto.VerifiedNameCertificate.decode(raw);
    if (!cert.details || cert.details.length === 0) return null;
    const details = proto.VerifiedNameCertificate.Details.decode(cert.details);
    return cleanVerifiedName(details.verifiedName);
  } catch {
    return null;
  }
}

const childByTag = (node: BinaryNode | undefined, tag: string): BinaryNode | undefined =>
  Array.isArray(node?.content) ? (node.content as BinaryNode[]).find((c) => c?.tag === tag) : undefined;

/** Protocolo usync `business` → nombre verificado (string) o null si la cuenta no es de empresa o no lo trae. */
export class ConectaiaUSyncBusinessProtocol {
  readonly name = 'business';

  getQueryElement(): BinaryNode {
    return { tag: 'business', attrs: {}, content: [{ tag: 'verified_name', attrs: {} }] };
  }

  getUserElement(): BinaryNode | null {
    return null;
  }

  parser(node: BinaryNode): string | null {
    if (node?.tag !== 'business') return null;
    const vn = childByTag(node, 'verified_name');
    return verifiedNameFromCertificate(vn?.content instanceof Uint8Array ? vn.content : null);
  }
}

/** Mínimo de `USyncQuery` que se usa (para probar sin socket). */
export interface USyncQueryLike {
  protocols: unknown[];
  withMode(mode: string): USyncQueryLike;
  withContext(context: string): USyncQueryLike;
  withUser(user: unknown): USyncQueryLike;
}

export interface VerifiedNameDeps {
  newQuery(): USyncQueryLike;
  newUser(jid: string): unknown;
  execute(query: USyncQueryLike): Promise<{ list?: Array<Record<string, unknown>> } | undefined>;
}

export const VERIFIED_NAME_TIMEOUT_MS = 3_000;

/**
 * Nombre verificado de UN jid de usuario (`@s.whatsapp.net` o `@lid`), o null. Modo `full` / contexto `background`, como
 * whatsmeow `GetUserInfo`. Nunca lanza y no espera más de `timeoutMs` (fetchProfile no debe volverse lento por esto).
 */
export async function fetchVerifiedName(
  jid: string | null | undefined,
  deps: VerifiedNameDeps,
  timeoutMs = VERIFIED_NAME_TIMEOUT_MS,
): Promise<string | null> {
  if (typeof jid !== 'string' || !/^\d+(:\d+)?@(s\.whatsapp\.net|lid)$/.test(jid)) return null;
  const bare = jid.replace(/:\d+@/, '@');
  let timer: NodeJS.Timeout | undefined;
  try {
    const query = deps.newQuery().withMode('full').withContext('background');
    query.protocols.push(new ConectaiaUSyncBusinessProtocol());
    query.withUser(deps.newUser(bare));
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), timeoutMs);
    });
    const result = await Promise.race([deps.execute(query), timeout]);
    const list = Array.isArray(result?.list) ? result.list : [];
    const entry = list.find((e) => e?.id === bare) ?? (list.length === 1 ? list[0] : undefined);
    return cleanVerifiedName(entry?.business);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
