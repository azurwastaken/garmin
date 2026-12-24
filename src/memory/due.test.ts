import { Result, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { dueIn, dueTyped } from './due.ts'
import type { Due } from './due.ts'

// The dates of RULES.md « Memory »: check/dates/phrases.json's 72 phrases, said on Thursday
// 2026-12-24 at 10:00 in Paris (a third value is when it is said, a clock of that day or a day and
// its clock), then the ends of months, 29 February, the change of year and the two days the
// clocks change

// [what is written, the day or the day and its clock read (null: no date), when it is said]
type Phrase = readonly [string, string | null, string?]

const PHRASES: ReadonlyArray<Phrase> = [
  ['dentiste demain', '2026-12-25'],
  ['dentiste demain 14h', '2026-12-25T14:00'],
  ['dentiste demain à 14h30', '2026-12-25T14:30'],
  ['appeler la banque aujourd’hui', '2026-12-24'],
  ["appeler la banque aujourd'hui à 16h", '2026-12-24T16:00'],
  ['rendre le livre après-demain', '2026-12-26'],
  ['rendre le livre apres demain', '2026-12-26'],
  ['dentiste mardi 14h', '2026-12-29T14:00'],
  ['dentiste mardi', '2026-12-29'],
  ['dentiste mardi prochain', '2026-12-29'],
  ['réunion lundi à 9h', '2026-12-28T09:00'],
  ['réunion jeudi', '2026-12-31'],
  ['réunion vendredi 9h15', '2026-12-25T09:15'],
  ['courses samedi matin', '2026-12-26T09:00'],
  ['ciné samedi soir', '2026-12-26T20:00'],
  ['payer le loyer le 5', '2027-01-05'],
  ['payer le loyer le 28', '2026-12-28'],
  ['anniversaire de Léa le 12 janvier', '2027-01-12'],
  ['anniversaire de Léa 12 janvier', '2027-01-12'],
  ['anniversaire le 1er mars', '2027-03-01'],
  ['contrôle technique le 3 février 2027', '2027-02-03'],
  ['contrôle technique 03/02/2027', '2027-02-03'],
  ['contrôle technique le 03/02', '2027-02-03'],
  ["renouveler l'ordonnance dans 3 jours", '2026-12-27'],
  ["renouveler l'ordonnance dans une semaine", '2026-12-31'],
  ["renouveler l'ordonnance dans 2 semaines", '2027-01-07'],
  ['résilier dans 1 mois', '2027-01-24'],
  ['résilier dans deux mois', '2027-02-24'],
  ['sortir les poubelles ce soir', '2026-12-24T20:00'],
  ['prendre le colis cet après-midi', '2026-12-24T14:00'],
  ['prendre le colis demain matin', '2026-12-25T09:00'],
  ['déjeuner avec Paul demain midi', '2026-12-25T12:00'],
  ['appeler maman à 18h', '2026-12-24T18:00'],
  ['appeler maman à 18:30', '2026-12-24T18:30'],
  ['train dimanche 7h05', '2026-12-27T07:05'],
  ['envoyer le dossier avant vendredi', '2026-12-25'],
  ['le code du portail est 4512', null],
  ['Paul aime le vin blanc', null],
  ['acheter 12 œufs', null],
  ['taille 42 en chaussures', null],
  ['la voiture est garée au 2e sous-sol', null],
  ['prêté 20 euros à Marc', null],
  ['Marc est allergique aux noix', null],
  ['mot de la semaine : sérendipité', null],
  ['résilier dans un mois', '2027-01-24'],
  ['rappeler Marc 06 12 34 56 78', null],
  ['rappeler le 06 12 34 56 78', null],
  ['dentiste le 28 14h', '2026-12-28T14:00'],
  ['appeler maman ce soir', '2026-12-24', '20:30'],
  ['ranger ce matin', '2026-12-24'],
  ['réunion à 9h', '2026-12-25T09:00'],
  ['code wifi 12 01 1987', null],
  ['dentiste mardi 12 janvier 14h', '2027-01-12T14:00'],
  ['dentiste mardi 12', '2027-01-12'],
  ['réunion mardi après-midi 15h30', '2026-12-29T15:30'],
  ['appeler maman à 7h du soir', '2026-12-24T19:00'],
  ['réunion mardi 8h du matin', '2026-12-29T08:00'],
  ['ciné vendredi soir 21h', '2026-12-25T21:00'],
  ['payer le loyer le 30', '2027-03-30', '2027-01-31T10:00'],
  ['payer le loyer le 31', '2027-03-31', '2027-02-10T10:00'],
  ['anniversaire le 24', '2026-12-24'],
  ['le 24 décembre', '2026-12-24'],
  ['prendre 1/2 comprimé', null],
  ['garer la voiture le 3/2', '2027-02-03'],
  ['anniversaire de Léa le 29 février', '2028-02-29'],
  ['rendre le livre dans un mois', '2027-02-28', '2027-01-31T10:00'],
  ['dentiste mardi 26', '2027-01-26'],
  ['dentiste mardi 14 h', '2026-12-29T14:00'],
  ['courir samedi 20 km', '2026-12-26'],
  ['samedi une lessive', '2026-12-26'],
  ['dentiste le 12 fév.', '2027-02-12'],
  ['déjeuner à midi', '2026-12-25T12:00', '15:00'],
]

// A day and a clock in Paris in winter, as the table writes them
const saidAt = (said = '10:00') =>
  Date.parse(Str.includes('T')(said) ? `${said}:00+01:00` : `2026-12-24T${said}:00+01:00`)

const written = (due: Due | null) => {
  if (due === null) {
    return null
  }
  return due.clock === null ? due.day : `${due.day}T${due.clock}`
}

describe('dueIn', () => {
  test.for(PHRASES)('reads « %s » as %s', ([text, expected, said]) => {
    expect(written(dueIn(text, saidAt(said)))).toBe(expected)
  })

  // [what is written, when it is said with its offset, what is read]
  test.for([
    // The ends of months: a month added keeps its day or takes the month's last one
    ['dans un mois', '2027-03-31T10:00+02:00', '2027-04-30'],
    ['dans 1 mois', '2027-08-31T10:00+02:00', '2027-09-30'],
    ['payer le 31', '2027-04-05T10:00+02:00', '2027-05-31'],
    ['demain', '2027-01-31T10:00+01:00', '2027-02-01'],
    ['après-demain', '2027-02-27T10:00+01:00', '2027-03-01'],
    ['dentiste mardi 31', '2026-12-24T10:00+01:00', '2026-12-29'],
    // 29 February
    ['demain', '2028-02-28T10:00+01:00', '2028-02-29'],
    ['payer le 29', '2027-02-10T10:00+01:00', '2027-03-29'],
    ['payer le 29', '2028-02-10T10:00+01:00', '2028-02-29'],
    ['anniversaire le 29 février', '2028-03-01T10:00+01:00', '2032-02-29'],
    ['dans un mois', '2028-01-29T10:00+01:00', '2028-02-29'],
    ['dans un mois', '2027-01-29T10:00+01:00', '2027-02-28'],
    ['le 29/02', '2027-01-10T10:00+01:00', '2028-02-29'],
    // The change of year
    ['demain', '2026-12-31T10:00+01:00', '2027-01-01'],
    ['payer le 2', '2026-12-31T10:00+01:00', '2027-01-02'],
    ['réunion lundi', '2026-12-31T10:00+01:00', '2027-01-04'],
    ['le 31 décembre', '2027-01-01T10:00+01:00', '2027-12-31'],
    ['rendez-vous 12/01', '2026-12-31T10:00+01:00', '2027-01-12'],
    ['dans 2 semaines', '2026-12-25T10:00+01:00', '2027-01-08'],
    ['réunion à 9h', '2026-12-31T23:30+01:00', '2027-01-01T09:00'],
    // The clocks go forward on 2027-03-28 at 02:00, back on 2027-10-31 at 03:00
    ['demain', '2027-03-27T23:30+01:00', '2027-03-28'],
    ['demain', '2027-03-28T00:30+01:00', '2027-03-29'],
    ['sortir ce soir', '2027-03-28T10:00+02:00', '2027-03-28T20:00'],
    ['réunion à 3h', '2027-03-28T03:30+02:00', '2027-03-29T03:00'],
    ['réunion à 4h', '2027-03-28T03:30+02:00', '2027-03-28T04:00'],
    ['demain', '2027-10-31T02:30+01:00', '2027-11-01'],
    ['sortir ce soir', '2027-10-31T02:30+02:00', '2027-10-31T20:00'],
    ['réunion à 2h', '2027-10-31T02:30+01:00', '2027-11-01T02:00'],
    ['réunion à 2h45', '2027-10-31T02:30+01:00', '2027-10-31T02:45'],
    // A clock alone counts after « à », « vers » or « avant », else it is no date
    ['appeler vers 14h', '2026-12-24T10:00+01:00', '2026-12-24T14:00'],
    ['payer avant 18h', '2026-12-24T10:00+01:00', '2026-12-24T18:00'],
    ['dentiste 14h', '2026-12-24T10:00+01:00', null],
    ['courir le matin', '2026-12-24T10:00+01:00', null],
    // What is written wins: a clock in figures over a word of the day, even past
    ['ce soir à 8h', '2026-12-24T10:00+01:00', '2026-12-24T20:00'],
    ['appeler aujourd’hui à 9h', '2026-12-24T10:00+01:00', '2026-12-24T09:00'],
    ['aujourd’hui midi', '2026-12-24T15:00+01:00', '2026-12-24'],
    ['réunion 14 heures demain', '2026-12-24T10:00+01:00', '2026-12-25T14:00'],
    ['payer le 5 €', '2026-12-24T10:00+01:00', null],
  ] as const)('reads « %s » said at %s as %s', ([text, said, expected]) => {
    expect(written(dueIn(text, Date.parse(said)))).toBe(expected)
  })
})

describe('dueTyped', () => {
  test.for([
    [{ day: '', clock: '' }, Result.succeed(null)],
    [{ day: ' 2027-01-05 ', clock: '' }, Result.succeed({ day: '2027-01-05', clock: null })],
    [{ day: '2027-01-05', clock: '14:30' }, Result.succeed({ day: '2027-01-05', clock: '14:30' })],
    [
      { day: '', clock: '14:30' },
      Result.fail('Une heure sans jour ne se garde pas : donne aussi le jour.'),
    ],
    [{ day: '2027-02-30', clock: '' }, Result.fail('« 2027-02-30 » n’est pas un jour.')],
    [{ day: '2027-01-05', clock: '25:00' }, Result.fail('« 25:00 » n’est pas une heure (HH:MM).')],
  ] as const)('reads %o', ([typed, expected]) => {
    expect(dueTyped(typed)).toStrictEqual(expected)
  })
})
