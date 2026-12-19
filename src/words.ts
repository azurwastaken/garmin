// Text as a search reads it: lowercase, without accents ('Vaste latéral' → 'vaste lateral')
export const fold = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()

export const words = (text: string) =>
  fold(text)
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
