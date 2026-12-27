// node --import ./.github/clock.mjs …: a server that lives at another hour, moved by CLOCK_SHIFT (ms).
// A trial's own, over made-up data.
const offset = Number(process.env.CLOCK_SHIFT) || 0
const Real = Date
function Shifted(...args) {
  if (!new.target) return new Real(Real.now() + offset).toString()
  return args.length === 0 ? new Real(Real.now() + offset) : new Real(...args)
}
Shifted.prototype = Real.prototype
Shifted.now = () => Real.now() + offset
Shifted.parse = Real.parse
Shifted.UTC = Real.UTC
globalThis.Date = Shifted
