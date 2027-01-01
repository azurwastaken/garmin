// node scripts/movekit.mjs <release tag> > src/strength/movekit.json: the exercise library's data
// (strength/library.ts), from MoveKit's open exercise database (github.com/movekit-dev/
// exercise-database, data/ only, CC BY 4.0). Kept per exercise: its French name, aliases and one
// line of how-to, its English name, its muscles, equipment and level, the pattern of its movement,
// whether it is done one side at a time, held, or with two implements. One exercise a line, so a
// new release reads as a diff. Its videos and stills are not under that licence: no address of one
// is kept.
const tag = process.argv[2]
if (tag === undefined || !/^v[0-9.]+$/u.test(tag)) {
  console.error('usage: node scripts/movekit.mjs <release tag, e.g. v1.0.20261210>')
  process.exit(2)
}

const read = async (file) => {
  const url = `https://raw.githubusercontent.com/movekit-dev/exercise-database/${tag}/data/${file}`
  const response = await fetch(url, { headers: { 'user-agent': 'generic-client' } })
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`)
  }
  return response.json()
}
const [catalog, french] = await Promise.all([read('exercises.json'), read('i18n/fr.json')])

const slug = (name) => name.toLowerCase().replaceAll(' ', '-')
// slug → French label, the names the exercises use
const labels = (names) =>
  Object.fromEntries(Object.entries(names).map(([name, label]) => [slug(name), label]))

// Done one side at a time by their own steps (« finish the set on one side before switching »,
// « swap arms »), though `isUnilateral` says no
const ONE_SIDE = new Set([
  'bayesian-curl',
  'bodyweight-hip-abduction',
  'cable-hip-abduction',
  'cable-supinating-row',
  'eccentric-calf-lowers',
  'fire-hydrants',
  'quadruped-bent-knee-hip-extension',
  'slider-adductor-slide',
  'standing-cable-hip-abduction',
])
// Called static, yet counted in repetitions
const REPEATED = new Set([
  'hang-clean',
  'hang-power-clean',
  'hang-snatch',
  'l-sit-pull-up',
  'side-plank-lateral-raise',
])

const exercises = catalog.exercises
  .map((exercise) => {
    const { name, aliases, description } = french.exercises[exercise.slug]
    return {
      slug: exercise.slug,
      name: name.replaceAll("'", '’'),
      english: exercise.name,
      aliases,
      how: description.replaceAll("'", '’'),
      muscles: exercise.primaryMuscles.map(slug),
      secondary: exercise.secondaryMuscles.map(slug),
      equipment: exercise.equipment.map(slug),
      level: exercise.difficulty,
      pattern: exercise.movementPattern.map(slug),
      one_side: exercise.isUnilateral || ONE_SIDE.has(exercise.slug),
      held: exercise.forceType === 'static' && !REPEATED.has(exercise.slug),
      pair: exercise.implementsNeeded === 2,
    }
  })
  .toSorted((a, b) => (a.slug < b.slug ? -1 : 1))

process.stdout.write(`{
  "source": "MoveKit exercise database ${tag} (https://movekit.com), CC BY 4.0: a selection of its fields, muscles and equipment as slugs",
  "muscles": ${JSON.stringify(labels(french.muscles))},
  "equipment": ${JSON.stringify(labels(french.equipment))},
  "levels": ${JSON.stringify(french.difficulties)},
  "exercises": [
${exercises.map((exercise) => `    ${JSON.stringify(exercise)}`).join(',\n')}
  ]
}
`)
