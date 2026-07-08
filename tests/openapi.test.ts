import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { spec } from '../src/openapi/spec.js';

// Los tests de la spec en sí no necesitan BD — leen el objeto estático directamente.
// El test HTTP sí necesita la app levantada (sin BD activa, solo el endpoint de spec).

describe('GET /api/v1/openapi.json — endpoint público', () => {
  it('retorna HTTP 200 sin autenticación', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
  });

  it('retorna Content-Type application/json', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });

  it('el body contiene la especificación OpenAPI completa', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.body).toHaveProperty('openapi');
    expect(String(res.body.openapi)).toMatch(/^3\./);
    expect(res.body.info?.title).toBeTruthy();
  });
});

describe('Spec OpenAPI — estructura y contenido (AC: 1, 4, 5)', () => {
  it('tiene versión OpenAPI 3.x', () => {
    expect(spec.openapi).toMatch(/^3\./);
  });

  it('info.title no está vacío', () => {
    expect(spec.info.title).toBeTruthy();
    expect(spec.info.title.length).toBeGreaterThan(0);
  });

  it('info.version está definida', () => {
    expect(spec.info.version).toBeTruthy();
  });

  it('info.description menciona autenticación y límite de uso (AC: 5)', () => {
    expect(spec.info.description).toContain('60');
    expect(spec.info.description).toMatch(/token/i);
  });

  it('components.securitySchemes.BearerAuth existe con type http y scheme bearer (AC: 4)', () => {
    const bearerAuth = spec.components.securitySchemes.BearerAuth;
    expect(bearerAuth).toBeDefined();
    expect(bearerAuth.type).toBe('http');
    expect(bearerAuth.scheme).toBe('bearer');
    expect(bearerAuth.description).toBeTruthy();
  });

  it('servers está definido y tiene al menos un server', () => {
    expect(spec.servers).toBeDefined();
    expect(spec.servers.length).toBeGreaterThan(0);
  });
});

describe('Spec OpenAPI — endpoint POST /orders (AC: 1, 2, 5)', () => {
  const postOrders = spec.paths['/orders'].post;

  it('el path /orders con método POST existe', () => {
    expect(postOrders).toBeDefined();
    expect(postOrders.operationId).toBe('createOrder');
  });

  it('requiere autenticación BearerAuth', () => {
    expect(postOrders.security).toEqual([{ BearerAuth: [] }]);
  });

  it('documenta response 201', () => {
    expect(postOrders.responses[201]).toBeDefined();
  });

  it('documenta response 400', () => {
    expect(postOrders.responses[400]).toBeDefined();
  });

  it('documenta response 401', () => {
    expect(postOrders.responses[401]).toBeDefined();
  });

  it('documenta response 403', () => {
    expect(postOrders.responses[403]).toBeDefined();
  });

  it('documenta response 429 (rate limiting — AC: 5)', () => {
    expect(postOrders.responses[429]).toBeDefined();
  });

  it('description menciona el límite de 60 requests/minuto (AC: 5)', () => {
    expect(postOrders.description).toContain('60');
    expect(postOrders.description).toContain('429');
  });

  it('tiene request body con schema', () => {
    expect(postOrders.requestBody).toBeDefined();
    expect(postOrders.requestBody?.required).toBe(true);
  });
});

describe('Spec OpenAPI — endpoint GET /orders/{id} (AC: 1)', () => {
  const getOrder = spec.paths['/orders/{id}'].get;

  it('el path /orders/{id} con método GET existe', () => {
    expect(getOrder).toBeDefined();
    expect(getOrder.operationId).toBe('getOrder');
  });

  it('documenta response 200', () => {
    expect(getOrder.responses[200]).toBeDefined();
  });

  it('documenta response 401', () => {
    expect(getOrder.responses[401]).toBeDefined();
  });

  it('documenta response 404', () => {
    expect(getOrder.responses[404]).toBeDefined();
  });

  it('tiene parámetro id de tipo path', () => {
    const idParam = getOrder.parameters[0];
    expect(idParam).toBeDefined();
    expect(idParam.name).toBe('id');
    expect(idParam.in).toBe('path');
    expect(idParam.required).toBe(true);
  });
});

describe('Spec OpenAPI — opacidad de stock (AC: 2)', () => {
  it('B2bOrderResultItem NO contiene propiedades de stock interno', () => {
    const schema = spec.components.schemas.B2bOrderResultItem;
    const props = Object.keys(schema.properties);
    expect(props).not.toContain('stock');
    expect(props).not.toContain('safe_threshold');
    expect(props).not.toContain('safeThreshold');
    expect(props).not.toContain('isBlocked');
    expect(props).not.toContain('quantity');
    expect(props).not.toContain('allocated');
    expect(props).not.toContain('available');
  });

  it('B2bOrderResultItem SÍ contiene confirmedQuantity y requestedQuantity', () => {
    const schema = spec.components.schemas.B2bOrderResultItem;
    const props = Object.keys(schema.properties);
    expect(props).toContain('confirmedQuantity');
    expect(props).toContain('requestedQuantity');
  });

  it('B2bOrderDetailItem NO contiene propiedades de stock interno', () => {
    const schema = spec.components.schemas.B2bOrderDetailItem;
    const props = Object.keys(schema.properties);
    expect(props).not.toContain('stock');
    expect(props).not.toContain('safe_threshold');
    expect(props).not.toContain('safeThreshold');
    expect(props).not.toContain('isBlocked');
    expect(props).not.toContain('warningThreshold');
    expect(props).not.toContain('criticalThreshold');
  });

  it('B2bOrderResponseData NO contiene propiedades de stock interno', () => {
    const schema = spec.components.schemas.B2bOrderResponseData;
    const props = Object.keys(schema.properties);
    expect(props).not.toContain('isBlocked');
    expect(props).not.toContain('stock');
  });

  it('la description de confirmedQuantity menciona posible ajuste sin revelar algoritmo', () => {
    const desc = spec.components.schemas.B2bOrderResultItem.properties.confirmedQuantity.description;
    expect(desc).toMatch(/menor|ajust/i);
    // Verifica que NO menciona FIFO ni umbrales
    expect(desc).not.toMatch(/FIFO|umbral|threshold|safe_threshold/i);
  });
});

describe('Spec OpenAPI — schemas de error (AC: 1)', () => {
  it('ErrorResponse existe con estructura canónica', () => {
    const schema = spec.components.schemas.ErrorResponse;
    expect(schema).toBeDefined();
    expect(schema.properties.error).toBeDefined();
  });

  it('ErrorResponseBody tiene code y message requeridos', () => {
    const schema = spec.components.schemas.ErrorResponseBody;
    expect(schema.required).toContain('code');
    expect(schema.required).toContain('message');
  });
});
