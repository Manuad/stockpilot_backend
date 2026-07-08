import { createRequire } from 'module';
import { spec } from '../src/openapi/spec.js';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const OpenAPISchemaValidator = require('openapi-schema-validator').default;

const validator = new OpenAPISchemaValidator({ version: 3 });
// spec is const-typed — cast to satisfy the validator's OpenAPI.Document type
const result = validator.validate(spec as object as Parameters<typeof validator.validate>[0]);

if (result.errors.length > 0) {
  console.error('❌ Errores de validación OpenAPI:');
  for (const err of result.errors) {
    console.error(' -', err.instancePath || '(root)', err.message);
  }
  process.exit(1);
}

console.log('✅ Especificación OpenAPI válida — sin errores.');
