/**
 * conectaia (TD-EVO-APPSTATE-HEALTH-001) — estado de la agenda (app-state) de una instancia para ConectaIA.
 *
 * El parche de Baileys (chats.js) anota en `blockedSince` desde cuándo cada colección de app-state está frenada por una clave que no
 * tenemos, y lo borra cuando vuelve a sincronizar. Evolution crea UNA memoria por instancia y la pasa en `conectaiaAppStateMemory`, así
 * sobrevive a las reconexiones del socket (no a un reinicio del proceso: `trackingSince` lo dice). GET /chat/appStateHealth la expone.
 * Sin nombres ni números: sólo colecciones y horas.
 */
export interface ConectaiaAppStateMemory {
  /** colección → ms desde que está frenada (lo escribe y lo borra el parche de Baileys) */
  readonly blockedSince: Map<string, number>;
  /** colección → ms del último pedido de recuperación completa al teléfono */
  readonly recoveryRequestedAt: Map<string, number>;
  /** ms desde que esta memoria existe (arranque de la instancia en este proceso) */
  trackingSince: number;
}

export function createAppStateMemory(now: number = Date.now()): ConectaiaAppStateMemory {
  return { blockedSince: new Map(), recoveryRequestedAt: new Map(), trackingSince: now };
}

/** Tras volver a vincular (logout + QR nuevo) no se arrastra nada de la sesión anterior. */
export function resetAppStateMemory(mem: ConectaiaAppStateMemory, now: number = Date.now()): void {
  mem.blockedSince.clear();
  mem.recoveryRequestedAt.clear();
  mem.trackingSince = now;
}

export interface AppStateHealth {
  connected: boolean;
  blocked: boolean;
  /** el más antiguo de los bloqueos vigentes (ISO), o null */
  blockedSince: string | null;
  collections: string[];
  lastRecoveryRequestAt: string | null;
  /** desde cuándo esta instancia lleva la cuenta: antes de esta hora no se sabe nada */
  trackingSince: string;
}

const iso = (ms: number | undefined | null) =>
  typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : null;

export function appStateHealthSnapshot(mem: ConectaiaAppStateMemory, connected: boolean): AppStateHealth {
  const entries = [...mem.blockedSince.entries()].filter(([, ms]) => typeof ms === 'number' && Number.isFinite(ms));
  const oldest = entries.length ? Math.min(...entries.map(([, ms]) => ms)) : null;
  const recoveries = [...mem.recoveryRequestedAt.values()].filter(
    (ms) => typeof ms === 'number' && Number.isFinite(ms),
  );
  return {
    connected,
    blocked: entries.length > 0,
    blockedSince: iso(oldest),
    collections: entries.map(([name]) => name).sort(),
    lastRecoveryRequestAt: iso(recoveries.length ? Math.max(...recoveries) : null),
    trackingSince: iso(mem.trackingSince) ?? new Date(0).toISOString(),
  };
}
