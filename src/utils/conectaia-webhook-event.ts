/**
 * conectaia — ¿la instancia está suscrita a este evento de webhook?
 *
 * Bug de upstream (v2.3.7): Baileys `groups.update` (renombre, descripción, ajustes del grupo) se emite como
 * `Events.GROUPS_UPDATE` = 'groups.update' → nombre de webhook `GROUPS_UPDATE`, pero el esquema de `webhook/set` sólo deja
 * suscribir `GROUP_UPDATE` (el plural se rechaza con 400). Resultado: ningún cliente recibía nunca un renombre de grupo.
 * Una suscripción a `GROUP_UPDATE` también recibe `GROUPS_UPDATE`. Cualquier otro evento, igual que antes.
 */
export function isWebhookEventSubscribed(events: unknown, webhookEvent: string): boolean {
  if (!Array.isArray(events)) return false;
  if (events.includes(webhookEvent)) return true;
  return webhookEvent === 'GROUPS_UPDATE' && events.includes('GROUP_UPDATE');
}
