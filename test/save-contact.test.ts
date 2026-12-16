/**
 * conectaia — «Agregar a la agenda» (POST /chat/saveContact). Ejecutar: npx tsx test/save-contact.test.ts (sin red, sin DB).
 */
import assert from 'node:assert/strict';

import { buildContactAction, contactIndexJid, firstNameOf } from '../src/utils/conectaia-save-contact';

// Índice: siempre el JID de teléfono.
assert.equal(contactIndexJid('+56 9 9867 4398'), '56998674398@s.whatsapp.net');
assert.equal(contactIndexJid('56998674398@s.whatsapp.net'), '56998674398@s.whatsapp.net');
assert.equal(contactIndexJid('56998674398:12@s.whatsapp.net'), '56998674398@s.whatsapp.net');
assert.equal(contactIndexJid('17051171205224@lid'), null);
assert.equal(contactIndexJid('120363000000000000@g.us'), null);
assert.equal(contactIndexJid('123'), null);

// Acción: nombre, primer nombre, LID si se conoce, y guardar en el teléfono por defecto.
assert.deepEqual(buildContactAction({ number: '56998674398', fullName: '  Carol Ríos  ' }, '17051171205224@lid'), {
  fullName: 'Carol Ríos',
  firstName: 'Carol',
  lidJid: '17051171205224@lid',
  saveOnPrimaryAddressbook: true,
});
assert.deepEqual(buildContactAction({ number: '56998674398', fullName: 'Carol', saveOnPhone: false }, null), {
  fullName: 'Carol',
  firstName: 'Carol',
  saveOnPrimaryAddressbook: false,
});
assert.equal(buildContactAction({ number: '1', fullName: 'X' }, '17051171205224:3@lid').lidJid, '17051171205224@lid');
// Un LID raro (no @lid) no viaja.
assert.equal(buildContactAction({ number: '1', fullName: 'X' }, '56998674398@s.whatsapp.net').lidJid, undefined);
assert.equal(firstNameOf('Pr. Michael Ramirez', 'Michael'), 'Michael');

console.log('save-contact: OK');
