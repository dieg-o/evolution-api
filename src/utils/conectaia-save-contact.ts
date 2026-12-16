/**
 * conectaia — «Agregar a la agenda»: guarda un contacto en la cuenta de WhatsApp conectada y, si se pide, en la agenda
 * del teléfono principal.
 *
 * Es la misma mutación de app-state que manda WhatsApp Web al crear un contacto (colección `critical_unblock_low`,
 * índice `['contact', <teléfono>@s.whatsapp.net]`, `syncAction.contactAction`). `saveOnPrimaryAddressbook: true` le pide
 * al teléfono principal que lo guarde también en su libreta. Baileys rc.9 la expone como `addOrEditContact(jid, action)`;
 * Baileys 7.2.x lee estas mutaciones con el teléfono en el índice y el LID en `lidJid` (`processContactAction`).
 *
 * Puro: arma el jid del índice y la acción; el servicio resuelve el LID y llama a `addOrEditContact`.
 */

export interface ConectaiaContactInput {
  /** Dígitos del teléfono (se aceptan `+`, espacios y guiones; también `…@s.whatsapp.net`). */
  number: string;
  fullName: string;
  firstName?: string;
  /** Guardar también en la agenda del teléfono principal. Por defecto, sí. */
  saveOnPhone?: boolean;
}

export interface ConectaiaContactAction {
  fullName: string;
  firstName: string;
  lidJid?: string;
  saveOnPrimaryAddressbook: boolean;
}

/** `+56 9 1234-5678` / `56912345678@s.whatsapp.net` → `56912345678@s.whatsapp.net`. Null si no es un teléfono. */
export function contactIndexJid(number: string): string | null {
  const raw = String(number ?? '').trim();
  if (/@(lid|g\.us|broadcast|newsletter)$/.test(raw)) return null;
  const user = raw.split('@')[0].split(':')[0];
  const digits = user.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return `${digits}@s.whatsapp.net`;
}

/** Primer nombre para `firstName` (WhatsApp lo usa en listas cortas); el que venga explícito gana. */
export function firstNameOf(fullName: string, firstName?: string): string {
  const explicit = String(firstName ?? '').trim();
  if (explicit) return explicit.slice(0, 100);
  return fullName.trim().split(/\s+/)[0]?.slice(0, 100) ?? '';
}

export function buildContactAction(input: ConectaiaContactInput, lidJid?: string | null): ConectaiaContactAction {
  const fullName = String(input.fullName ?? '')
    .trim()
    .slice(0, 200);
  const action: ConectaiaContactAction = {
    fullName,
    firstName: firstNameOf(fullName, input.firstName),
    saveOnPrimaryAddressbook: input.saveOnPhone !== false,
  };
  if (lidJid && /@lid$/.test(lidJid)) action.lidJid = lidJid.replace(/:\d+@/, '@');
  return action;
}
