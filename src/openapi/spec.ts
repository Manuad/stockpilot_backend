export const spec = {
  openapi: '3.0.3',
  info: {
    title: 'StockPilot B2B API',
    version: '1.0.0',
    description: `API REST para clientes externos B2B de StockPilot.

Para obtener un token de acceso, contacte al administrador de su cuenta de StockPilot.
El token se genera desde la sección **Clientes → Acceso API** en el panel de administración.
Una vez generado, el valor del token solo se muestra una vez al momento de creación.

**Autenticación:** Incluya el token en el header \`Authorization: Bearer <token>\`.

**Límite de uso:** 60 requests por minuto por token. Exceder este límite retorna HTTP 429.

**Opacidad de inventario:** El sistema no expone el stock real, umbrales de seguridad
ni métricas internas de inventario en ninguna respuesta. Solo se informan las cantidades
confirmadas para su pedido.`,
  },
  servers: [
    {
      url: '/api/v1',
      description: 'StockPilot API v1',
    },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description:
          'Token de acceso B2B generado por el administrador del tenant en la UI de StockPilot ' +
          '(sección Clientes → Acceso API). El valor del token solo se muestra una vez al crearse.',
      },
    },
    schemas: {
      B2bOrderItem: {
        type: 'object',
        required: ['sku', 'quantity'],
        properties: {
          sku: {
            type: 'string',
            minLength: 1,
            description: 'Código SKU único del artículo en el catálogo del tenant.',
            example: 'PROD-001',
          },
          quantity: {
            type: 'integer',
            minimum: 1,
            description: 'Cantidad solicitada del artículo.',
            example: 10,
          },
        },
      },
      B2bOrderRequest: {
        type: 'object',
        required: ['items'],
        properties: {
          type: {
            type: 'string',
            enum: ['order', 'quote'],
            default: 'order',
            description:
              'Tipo de solicitud. `order` crea un pedido con asignación de stock inmediata. ' +
              '`quote` crea una cotización para revisión interna antes de comprometer stock.',
          },
          items: {
            type: 'array',
            minItems: 1,
            items: { $ref: '#/components/schemas/B2bOrderItem' },
            description: 'Lista de artículos solicitados. Se requiere al menos un artículo.',
          },
        },
      },
      B2bOrderResultItem: {
        type: 'object',
        required: ['sku', 'requestedQuantity', 'confirmedQuantity'],
        properties: {
          sku: {
            type: 'string',
            description: 'Código SKU del artículo.',
            example: 'PROD-001',
          },
          requestedQuantity: {
            type: 'integer',
            description: 'Cantidad solicitada originalmente por el cliente.',
            example: 10,
          },
          confirmedQuantity: {
            type: 'integer',
            description:
              'Cantidad asignada por el sistema. Puede ser menor a la solicitada si el ' +
              'inventario está bajo los mínimos de operación del tenant. El sistema no ' +
              'informa el motivo ni el nivel de inventario real.',
            example: 8,
          },
        },
      },
      B2bOrderResponseData: {
        type: 'object',
        required: ['orderId', 'orderNumber', 'items'],
        properties: {
          orderId: {
            type: 'string',
            format: 'uuid',
            description: 'Identificador único del pedido en el sistema.',
            example: '550e8400-e29b-41d4-a716-446655440000',
          },
          orderNumber: {
            type: 'string',
            description: 'Número de pedido legible. Formato: ORD-NNN.',
            example: 'ORD-042',
          },
          items: {
            type: 'array',
            items: { $ref: '#/components/schemas/B2bOrderResultItem' },
          },
        },
      },
      B2bOrderResponse: {
        type: 'object',
        required: ['data'],
        properties: {
          data: { $ref: '#/components/schemas/B2bOrderResponseData' },
        },
      },
      B2bOrderDetailItem: {
        type: 'object',
        required: ['sku', 'name', 'requestedQuantity', 'confirmedQuantity'],
        properties: {
          sku: {
            type: 'string',
            description: 'Código SKU del artículo.',
            example: 'PROD-001',
          },
          name: {
            type: 'string',
            description: 'Nombre del artículo en el catálogo.',
            example: 'Producto de Ejemplo',
          },
          requestedQuantity: {
            type: 'integer',
            description: 'Cantidad solicitada originalmente.',
            example: 10,
          },
          confirmedQuantity: {
            type: 'integer',
            description: 'Cantidad confirmada por el sistema al momento de crear el pedido.',
            example: 8,
          },
        },
      },
      B2bOrderDetailResponseData: {
        type: 'object',
        required: ['id', 'orderNumber', 'status', 'createdAt', 'items'],
        properties: {
          id: {
            type: 'string',
            format: 'uuid',
            description: 'Identificador único del pedido.',
            example: '550e8400-e29b-41d4-a716-446655440000',
          },
          orderNumber: {
            type: 'string',
            description: 'Número de pedido legible.',
            example: 'ORD-042',
          },
          status: {
            type: 'string',
            enum: ['backlog', 'new', 'todo', 'done', 'canceled'],
            description:
              'Estado actual del pedido en el tablero Kanban. ' +
              '`backlog`: recibido, en cola. `new`: asignado al equipo. ' +
              '`todo`: en preparación. `done`: completado y entregado. ' +
              '`canceled`: cancelado.',
            example: 'new',
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            description: 'Fecha y hora de creación del pedido (ISO 8601 UTC).',
            example: '2026-07-03T12:00:00Z',
          },
          items: {
            type: 'array',
            items: { $ref: '#/components/schemas/B2bOrderDetailItem' },
          },
        },
      },
      B2bOrderDetailResponse: {
        type: 'object',
        required: ['data'],
        properties: {
          data: { $ref: '#/components/schemas/B2bOrderDetailResponseData' },
        },
      },
      ErrorResponseBody: {
        type: 'object',
        required: ['code', 'message'],
        properties: {
          code: {
            type: 'string',
            description: 'Código de error interno para identificación programática.',
            example: 'VALIDATION_ERROR',
          },
          message: {
            type: 'string',
            description: 'Descripción legible del error.',
            example: 'Datos inválidos en la solicitud.',
          },
          details: {
            type: 'object',
            description: 'Detalles adicionales del error (ej. campos con validación fallida).',
            additionalProperties: true,
          },
        },
      },
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { $ref: '#/components/schemas/ErrorResponseBody' },
        },
      },
    },
  },
  paths: {
    '/orders': {
      post: {
        operationId: 'createOrder',
        tags: ['Pedidos B2B'],
        summary: 'Crear pedido o cotización',
        description:
          'Crea un nuevo pedido (order) o cotización (quote) para el cliente externo autenticado.\n\n' +
          'El sistema asigna las cantidades disponibles según los mínimos de operación del tenant. ' +
          'Si la cantidad asignable es menor a la solicitada, el sistema la ajusta silenciosamente — ' +
          'la respuesta refleja las cantidades confirmadas sin exponer el inventario real ni los umbrales.\n\n' +
          '**Límite de uso:** 60 requests por minuto por token. HTTP 429 al exceder.',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/B2bOrderRequest' },
              examples: {
                pedido_simple: {
                  summary: 'Pedido de un artículo',
                  value: {
                    items: [{ sku: 'PROD-001', quantity: 5 }],
                  },
                },
                pedido_multiple: {
                  summary: 'Pedido de múltiples artículos',
                  value: {
                    type: 'order',
                    items: [
                      { sku: 'PROD-001', quantity: 10 },
                      { sku: 'PROD-002', quantity: 3 },
                    ],
                  },
                },
                cotizacion: {
                  summary: 'Cotización para revisión',
                  value: {
                    type: 'quote',
                    items: [{ sku: 'PROD-001', quantity: 50 }],
                  },
                },
              },
            },
          },
        },
        responses: {
          201: {
            description:
              'Pedido creado exitosamente. La respuesta incluye las cantidades confirmadas, ' +
              'que pueden diferir de las solicitadas si el inventario está bajo mínimos.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/B2bOrderResponse' },
                examples: {
                  pedido_confirmado: {
                    summary: 'Pedido con cantidades completas',
                    value: {
                      data: {
                        orderId: '550e8400-e29b-41d4-a716-446655440000',
                        orderNumber: 'ORD-042',
                        items: [
                          { sku: 'PROD-001', requestedQuantity: 10, confirmedQuantity: 10 },
                        ],
                      },
                    },
                  },
                  pedido_ajustado: {
                    summary: 'Pedido con cantidad ajustada por disponibilidad',
                    value: {
                      data: {
                        orderId: '550e8400-e29b-41d4-a716-446655440001',
                        orderNumber: 'ORD-043',
                        items: [
                          { sku: 'PROD-001', requestedQuantity: 50, confirmedQuantity: 20 },
                        ],
                      },
                    },
                  },
                  pedido_sin_stock: {
                    summary: 'Pedido sin cantidad disponible (cantidad = 0)',
                    value: {
                      data: {
                        orderId: '550e8400-e29b-41d4-a716-446655440002',
                        orderNumber: 'ORD-044',
                        items: [
                          { sku: 'PROD-001', requestedQuantity: 100, confirmedQuantity: 0 },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
          400: {
            description: 'Error de validación. SKU no encontrado, cantidad inválida, u otros errores de request.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: {
                  error: {
                    code: 'VALIDATION_ERROR',
                    message: 'Datos inválidos en la solicitud.',
                    details: { items: ['Se requiere al menos un artículo.'] },
                  },
                },
              },
            },
          },
          401: {
            description: 'Token inválido, no proporcionado o revocado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: {
                  error: {
                    code: 'TOKEN_INVALID',
                    message: 'Token de autenticación inválido.',
                  },
                },
              },
            },
          },
          403: {
            description: 'Token pausado temporalmente por el administrador.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: {
                  error: {
                    code: 'TOKEN_PAUSED',
                    message: 'El acceso está suspendido temporalmente.',
                  },
                },
              },
            },
          },
          409: {
            description: 'Conflicto al generar el número de pedido. Reintente la solicitud.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: {
                  error: {
                    code: 'ORDER_NUMBER_CONFLICT',
                    message: 'No se pudo generar el pedido. Intenta de nuevo.',
                  },
                },
              },
            },
          },
          429: {
            description: 'Límite de requests excedido (60 por minuto por token).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: {
                  error: {
                    code: 'RATE_LIMIT_EXCEEDED',
                    message: 'Demasiadas solicitudes. Intente en un momento.',
                  },
                },
              },
            },
          },
        },
      },
    },
    '/orders/{id}': {
      get: {
        operationId: 'getOrder',
        tags: ['Pedidos B2B'],
        summary: 'Consultar estado de un pedido',
        description:
          'Retorna el estado actual e información de un pedido previamente creado. ' +
          'Solo se pueden consultar pedidos creados por el cliente externo autenticado.',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: {
              type: 'string',
              format: 'uuid',
            },
            description: 'Identificador UUID del pedido (retornado en `orderId` al crear el pedido).',
            example: '550e8400-e29b-41d4-a716-446655440000',
          },
        ],
        responses: {
          200: {
            description: 'Información del pedido.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/B2bOrderDetailResponse' },
                example: {
                  data: {
                    id: '550e8400-e29b-41d4-a716-446655440000',
                    orderNumber: 'ORD-042',
                    status: 'new',
                    createdAt: '2026-07-03T12:00:00Z',
                    items: [
                      {
                        sku: 'PROD-001',
                        name: 'Producto de Ejemplo',
                        requestedQuantity: 10,
                        confirmedQuantity: 10,
                      },
                    ],
                  },
                },
              },
            },
          },
          401: {
            description: 'Token inválido, no proporcionado o revocado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          403: {
            description: 'Token pausado o el pedido no pertenece al cliente autenticado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          404: {
            description: 'Pedido no encontrado.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
                example: {
                  error: {
                    code: 'NOT_FOUND',
                    message: 'Pedido no encontrado.',
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;
