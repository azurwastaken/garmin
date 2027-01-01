import { Query } from 'effect/ui'

// What a command of the pages makes stale: the queries carrying the tag read again
// (see each query in this directory, and a command's `invalidates`)

// The Garmin session, the syncs and what they bring in
export const GarminTag = Query.Tag('garmin')
export const CaffeineTag = Query.Tag('caffeine')
export const MealsTag = Query.Tag('meals')
// The food diary: the app's own, and Yazio's as synced
export const FoodTag = Query.Tag('food')
// The nutrition plan, the body's measurements
export const NutritionTag = Query.Tag('nutrition')
// The journal's notes, the pains pinned on the body map
export const JournalTag = Query.Tag('journal')
// The blood tests and Claude's readings of them
export const BloodTag = Query.Tag('blood')
// The things to remember
export const MemoryTag = Query.Tag('memory')
// What is known of the owner for good, that a question carries
export const ProfileTag = Query.Tag('profile')
// The strength logbook and the machines' settings
export const StrengthTag = Query.Tag('strength')
export const RacesTag = Query.Tag('races')
// The life goals, their ticks and values
export const GoalsTag = Query.Tag('goals')
// The seasons on file
export const SeasonsTag = Query.Tag('seasons')
// The trials on oneself, and what was decided of them
export const ExperimentsTag = Query.Tag('experiments')
// The coach's choices, and what it said
export const CoachTag = Query.Tag('coach')
// The status periods (ill, injured, away) the morning reads
export const StatusTag = Query.Tag('status')
// Where the run's weather is asked for
export const WeatherTag = Query.Tag('weather')
// A map area's download
export const AreaTag = Query.Tag('area')
// The applications allowed on the MCP
export const AccessTag = Query.Tag('access')
