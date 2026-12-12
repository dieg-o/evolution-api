/**
 * conectaia — bloquear / desbloquear un contacto con el formato que WhatsApp exige hoy.
 *
 * WhatsApp ahora responde `bad-request` al `<iq xmlns="blocklist">` si el `<item>` lleva el JID de teléfono
 * (`…@s.whatsapp.net`), que es lo que manda `updateBlockStatus` de Baileys rc.9. Pide el LID del contacto en `jid` y, al
 * bloquear, el JID de teléfono en `pn_jid`. Es lo que hace Baileys 7.2.x (`updateBlockStatus` con `getLIDForPN` /
 * `getPNForLID`); aquí se arma igual, sin parchear Baileys, usando el `lidMapping` que rc.9 ya trae.
 *
 * Puro: recibe las búsquedas de LID/PN, devuelve el nodo; el servicio lo manda con `client.query`.
 */
import type { BinaryNode } from 'baileys';

export type BlockAction = 'block' | 'unblock';

export interface LidLookups {
  getLIDForPN(pn: string): Promise<string | null | undefined>;
  getPNForLID(lid: string): Promise<string | null | undefined>;
}

const isLid = (jid: string): boolean => /@(hosted\.)?lid$/.test(jid);
const isPn = (jid: string): boolean => /@(s\.whatsapp\.net|hosted)$/.test(jid);

/** `user:device@server` → `user@server` (como `jidNormalizedUser`; `c.us` pasa a `s.whatsapp.net`). */
export function userJid(jid: string): string {
  const at = jid.lastIndexOf('@');
  if (at < 1) return jid;
  const user = jid.slice(0, at).split(':')[0];
  const server = jid.slice(at + 1);
  return `${user}@${server === 'c.us' ? 's.whatsapp.net' : server}`;
}

/** Nodo `<iq xmlns="blocklist" type="set"><item action jid=LID [pn_jid=PN]/></iq>`. Lanza si no se conoce el LID. */
export async function buildBlocklistNode(jid: string, action: BlockAction, lookups: LidLookups): Promise<BinaryNode> {
  const normalized = userJid(jid);
  let lid: string | null | undefined;
  let pn: string | null | undefined;

  if (isLid(normalized)) {
    lid = normalized;
    if (action === 'block') pn = await lookups.getPNForLID(normalized);
  } else if (isPn(normalized)) {
    pn = normalized;
    lid = await lookups.getLIDForPN(normalized);
  } else {
    throw new Error('invalid-jid');
  }

  if (!lid) throw new Error('lid-not-found');
  if (action === 'block' && !pn) throw new Error('pn-not-found');

  const attrs: Record<string, string> = { action, jid: userJid(lid) };
  if (action === 'block') attrs.pn_jid = userJid(pn as string);

  return {
    tag: 'iq',
    attrs: { xmlns: 'blocklist', to: '@s.whatsapp.net', type: 'set' },
    content: [{ tag: 'item', attrs }],
  };
}
