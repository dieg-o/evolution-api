# Fork ConectaIA de Evolution API 2.3.7

Base: tag `2.3.7` de EvolutionAPI/evolution-api (Apache-2.0, ver LICENSE). Cambios (aditivos, sin tocar la DB de Evolution):

1. `patches/baileys+7.0.0-rc.9.patch` (patch-package, corre en `postinstall` durante `npm ci`):
   - history sync: `processHistoryMessage` ya no descarta `phoneNumberToLidMappings` ni `lidJid/pnJid` de las conversaciones; los guarda (`storeLIDPNMappings`, `emitAll`) y emite `lid-mapping.update`.
   - `LIDMappingStore.onMappings` + `socket.js`: `lid-mapping.update` (declarado pero nunca emitido upstream) se emite por cada par nuevo.
2. `whatsapp.baileys.service.ts`: los webhooks `CONTACTS_UPSERT`/`CONTACTS_UPDATE` llevan `lid` y `phoneNumber` cuando Baileys los conoce; los pares de `lid-mapping.update` y los contactos de la historia sin nombre salen como `CONTACTS_UPDATE` en lotes de 100 `{remoteJid, lid, phoneNumber, instanceId}`. La escritura en DB y Chatwoot no cambia.
3. `Dockerfile`: copia `patches/` antes de `npm ci`. Se quitaron los workflows de upstream (publican a Docker Hub); `conectaia-image.yml` construye, prueba y publica en GHCR.

Rollback: volver a `evoapicloud/evolution-api:v2.3.7` (ver instrucciones en el repo conectaia).
