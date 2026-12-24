import { Schema, Record as Rec } from 'effect'

// A schema as the JSON Schema a client reads (the MCP's and REST's inputs, the answer Claude Code
// is held to): one document, its definitions under $defs
export const jsonSchemaOf = (schema: Schema.Top): Record<string, unknown> => {
  const document = Schema.toJsonSchemaDocument(schema)
  return Rec.keys(document.definitions).length === 0
    ? document.schema
    : { ...document.schema, $defs: document.definitions }
}
