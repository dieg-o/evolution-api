# Fork ConectaIA de Evolution API 2.3.7

Base: tag `2.3.7` de EvolutionAPI/evolution-api (Apache-2.0, ver LICENSE). Cambios (aditivos, sin tocar la DB de Evolution):

1. `patches/baileys+7.0.0-rc.9.patch` (patch-package, corre en `postinstall` durante `npm ci`):
   - history sync: `processHistoryMessage` ya no descarta `phoneNumberToLidMappings` ni `lidJid/pnJid` de las conversaciones; los guarda (`storeLIDPNMappings`, `emitAll`) y emite `lid-mapping.update`.
   - `LIDMappingStore.onMappings` + `socket.js`: `lid-mapping.update` (declarado pero nunca emitido upstream) se emite por cada par nuevo.
2. `whatsapp.baileys.service.ts`: los webhooks `CONTACTS_UPSERT`/`CONTACTS_UPDATE` llevan `lid` y `phoneNumber` cuando Baileys los conoce; los pares de `lid-mapping.update` y los contactos de la historia sin nombre salen como `CONTACTS_UPDATE` en lotes de 100 `{remoteJid, lid, phoneNumber, instanceId}`. La escritura en DB y Chatwoot no cambia.
3. `Dockerfile`: copia `patches/` antes de `npm ci`. Se quitaron los workflows de upstream (publican a Docker Hub); `conectaia-image.yml` construye, prueba y publica en GHCR.

Rollback: volver a `evoapicloud/evolution-api:v2.3.7` (ver instrucciones en el repo conectaia).

## Archivados del teléfono (TD-INBOX-ARCHIVE-SYNC-001)
- `CHATS_UPDATE` también lleva `{ remoteJid, instanceId, archived }` cuando se archiva o desarchiva en otro dispositivo (app-state `archiveChatAction`). El desarchivado automático por mensaje nuevo no se reenvía.
- `POST /chat/importArchivedChats/{instance}`: lee la foto de `regular_low` del servidor de WhatsApp (sólo lectura: no guarda versión ni emite eventos de Baileys) y manda los estados por `CHATS_UPDATE` con `source: 'import'`. Responde sólo conteos.

## Recibos que llegan antes de guardar el mensaje (TD-EVO-EARLY-RECEIPT-001)
- `messages.update`: si el mensaje propio (chat directo) aún no está en la base, «entregado»/«leído» se reenvía igual por `MESSAGES_UPDATE` en vez de descartarse. ConectaIA lo guarda y lo aplica al crear su mensaje.

## «Leído» de grupos hacia WhatsApp (TD-INBOX-GROUP-READ-OUT-001)
- `POST /chat/markMessageAsRead`: en grupos se conserva `participant` (el autor) de cada key. Antes se descartaba y WhatsApp no marcaba el grupo como leído, aunque la ruta respondía éxito.
- Los chats individuales identificados sólo por `@lid` también se marcan leídos; antes se descartaban en silencio.
