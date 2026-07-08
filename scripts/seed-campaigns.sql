-- =============================================================================
-- SEED CAMPAÑAS — Datos de prueba para el módulo de campañas
-- Requiere que seed.sql ya haya sido ejecutado (tenant y clientes base existentes)
--
-- Agrega:
--   · locality + debt a los 5 clientes del seed base
--   · 15 clientes nuevos distribuidos en 5 zonas, todos con email
--   · Pedidos históricos (kanban_cards done) para alimentar el cálculo de consumo
--     Alto  : ≥ 3 pedidos en los últimos 90 días
--     Medio : 1–2 pedidos en los últimos 90 días
--     Bajo  : 0 pedidos en los últimos 90 días
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_tenant   UUID := '0f3fa9f6-48ce-4669-9e63-3920c46a7603';
  v_op       UUID := '92adcc3a-ecb7-487e-ba8b-2d89bcc1deb5';

  -- IDs de los 5 clientes existentes (recreados dinámicamente por nombre)
  c_refac    UUID;
  c_taller   UUID;
  c_auto     UUID;
  c_moto     UUID;
  c_lubri    UUID;

  -- Nuevos clientes — Zona Guadalajara Centro
  c_gdl1 UUID := gen_random_uuid();
  c_gdl2 UUID := gen_random_uuid();
  c_gdl3 UUID := gen_random_uuid();

  -- Nuevos clientes — Zona Zapopan
  c_zap1 UUID := gen_random_uuid();
  c_zap2 UUID := gen_random_uuid();
  c_zap3 UUID := gen_random_uuid();

  -- Nuevos clientes — Zona Tlaquepaque
  c_tlaq1 UUID := gen_random_uuid();
  c_tlaq2 UUID := gen_random_uuid();
  c_tlaq3 UUID := gen_random_uuid();

  -- Nuevos clientes — Zona Tonalá
  c_ton1 UUID := gen_random_uuid();
  c_ton2 UUID := gen_random_uuid();
  c_ton3 UUID := gen_random_uuid();

  -- Nuevos clientes — Zona Tlajomulco
  c_tlaj1 UUID := gen_random_uuid();
  c_tlaj2 UUID := gen_random_uuid();
  c_tlaj3 UUID := gen_random_uuid();

  -- ítem de inventario para los pedidos ficticios
  i_ace4t UUID;

BEGIN

  -- Recuperar IDs de clientes existentes
  SELECT id INTO c_refac  FROM external_clients WHERE tenant_id = v_tenant AND name = 'Refaccionaria Martínez S.A.';
  SELECT id INTO c_taller FROM external_clients WHERE tenant_id = v_tenant AND name = 'Taller Pérez Hermanos';
  SELECT id INTO c_auto   FROM external_clients WHERE tenant_id = v_tenant AND name = 'Auto Express GDL S. de R.L.';
  SELECT id INTO c_moto   FROM external_clients WHERE tenant_id = v_tenant AND name = 'Motopartes del Norte S.A.';
  SELECT id INTO c_lubri  FROM external_clients WHERE tenant_id = v_tenant AND name = 'Lubricentro Central';

  -- Recuperar un ítem de inventario para los pedidos
  SELECT id INTO i_ace4t FROM inventory_items WHERE tenant_id = v_tenant AND sku = 'ACE-001';

  -- =========================================================================
  -- 1. Actualizar clientes existentes: agregar locality y debt
  -- =========================================================================
  UPDATE external_clients SET locality = 'Guadalajara Centro', debt = 0       WHERE id = c_refac;
  UPDATE external_clients SET locality = 'Zapopan',            debt = 4500.00 WHERE id = c_taller;
  UPDATE external_clients SET locality = 'Guadalajara Centro', debt = 0       WHERE id = c_auto;
  UPDATE external_clients SET locality = 'Tlaquepaque',        debt = 1200.00 WHERE id = c_moto;
  UPDATE external_clients SET locality = 'Tonalá',             debt = 0       WHERE id = c_lubri;

  -- =========================================================================
  -- 2. Nuevos clientes — 15 en 5 zonas, todos con email
  -- =========================================================================

  -- Zona: Guadalajara Centro
  INSERT INTO external_clients (id, tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, payment_mode, locality, debt, is_active)
  VALUES
    (c_gdl1, v_tenant, 'Distribuidora Omega GDL',    'DOG150302AB1', 'G03', '601', 'Av. Juárez 120, Guadalajara, JAL 44100', 'ventas@omega-gdl.com',     '33-1000-0001', 'credit',  'Guadalajara Centro', 0,       true),
    (c_gdl2, v_tenant, 'Talleres Rápidos del Centro','TRC200810CD2', 'G03', '612', 'Calle Hidalgo 45, Guadalajara, JAL 44100','taller.rapido@gmail.com', '33-1000-0002', 'prepaid', 'Guadalajara Centro', 890.00,  true),
    (c_gdl3, v_tenant, 'Autopartes El Volcán',       'AEV180515EF3', 'G03', '601', 'Morelos 890, Guadalajara, JAL 44160',    'compras@volcan.mx',        '33-1000-0003', 'credit',  'Guadalajara Centro', 0,       true);

  -- Zona: Zapopan
  INSERT INTO external_clients (id, tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, payment_mode, locality, debt, is_active)
  VALUES
    (c_zap1, v_tenant, 'Refacciones Norte Zapopan',  'RNZ170720GH4', 'G03', '601', 'Av. Vallarta 4500, Zapopan, JAL 45049', 'norte@refacciones-zap.com','33-2000-0001', 'credit',  'Zapopan', 2300.00, true),
    (c_zap2, v_tenant, 'Lubricantes Premium SA',     'LPS190301IJ5', 'G03', '601', 'Periférico Pte 1800, Zapopan, JAL 45010','premium@lubri.mx',        '33-2000-0002', 'credit',  'Zapopan', 0,       true),
    (c_zap3, v_tenant, 'Mecánica Integral Zapopan',  'MIZ210405KL6', 'G03', '612', 'Av. Patria 2200, Zapopan, JAL 45030',   'mecanica.int@hotmail.com', '33-2000-0003', 'prepaid', 'Zapopan', 0,       true);

  -- Zona: Tlaquepaque
  INSERT INTO external_clients (id, tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, payment_mode, locality, debt, is_active)
  VALUES
    (c_tlaq1, v_tenant, 'Motores y Más Tlaquepaque', 'MMT160902MN7', 'G03', '601', 'Calle Independencia 340, Tlaquepaque, JAL 45500', 'motores@mymas.mx',       '33-3000-0001', 'credit',  'Tlaquepaque', 0,       true),
    (c_tlaq2, v_tenant, 'Servicio Exprés Tlaque',    'SET220115OP8', 'G03', '612', 'Av. Revolución 120, Tlaquepaque, JAL 45580',      'servicio@exprestal.com', '33-3000-0002', 'prepaid', 'Tlaquepaque', 650.00,  true),
    (c_tlaq3, v_tenant, 'Aceites y Filtros JAL',     'AFJ140610QR9', 'G03', '601', 'Blvd. Aeropuerto 580, Tlaquepaque, JAL 45530',    'pedidos@filtrosjal.mx',  '33-3000-0003', 'credit',  'Tlaquepaque', 0,       true);

  -- Zona: Tonalá
  INSERT INTO external_clients (id, tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, payment_mode, locality, debt, is_active)
  VALUES
    (c_ton1, v_tenant, 'Taller Industrial Tonalá',   'TIT130225ST0', 'G03', '601', 'Av. Tonalá 780, Tonalá, JAL 45400',     'industrial@taller-ton.mx', '33-4000-0001', 'credit',  'Tonalá', 0,       true),
    (c_ton2, v_tenant, 'Distribuciones El Farol',    'DEF180910UV1', 'G03', '612', 'Calle Cruz del Valle 12, Tonalá, JAL 45400', 'farol@distribuciones.mx','33-4000-0002', 'prepaid', 'Tonalá', 3100.00, true),
    (c_ton3, v_tenant, 'Refac Express Tonalá',       'RET200730WX2', 'G03', '601', 'Periférico Sur 2340, Tonalá, JAL 45425', 'express@refacton.com',    '33-4000-0003', 'credit',  'Tonalá', 0,       true);

  -- Zona: Tlajomulco
  INSERT INTO external_clients (id, tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, payment_mode, locality, debt, is_active)
  VALUES
    (c_tlaj1, v_tenant, 'Autoservicio Tlajomulco',   'ATL170505YZ3', 'G03', '601', 'Carretera a Chapala 1200, Tlajomulco, JAL 45640', 'servicio@autotlaj.mx',   '33-5000-0001', 'credit',  'Tlajomulco', 0,       true),
    (c_tlaj2, v_tenant, 'Lubricentro del Sur',       'LDS150820AB4', 'G03', '601', 'Av. Federalismo Sur 890, Tlajomulco, JAL 45645',  'sur@lubricentro.mx',     '33-5000-0002', 'prepaid', 'Tlajomulco', 780.00,  true),
    (c_tlaj3, v_tenant, 'Mecánica Familiar Tlajom.', 'MFT210112CD5', 'G03', '612', 'Calle Morelos 34, Tlajomulco, JAL 45640',         'familiar@mectlaj.com',   '33-5000-0003', 'prepaid', 'Tlajomulco', 0,       true);

  -- =========================================================================
  -- 3. Pedidos históricos para calcular niveles de consumo
  --
  --    ALTO  (≥3 done en 90 días): c_refac, c_auto, c_gdl1, c_zap2, c_tlaq1, c_ton1
  --    MEDIO (1–2 done en 90 días): c_taller, c_moto, c_gdl3, c_zap1, c_tlaq3, c_ton3, c_tlaj1
  --    BAJO  (0 done en 90 días):   c_lubri, c_gdl2, c_zap3, c_tlaq2, c_ton2, c_tlaj2, c_tlaj3
  --
  --    Los clientes existentes (c_refac, c_taller, c_auto, c_moto) ya tienen pedidos
  --    del seed base — solo se agregan los que faltan para alcanzar el nivel deseado.
  -- =========================================================================

  -- c_refac ya tiene 3 pedidos done en 90 días → ALTO ✓ (del seed base: k1, k2, k6)
  -- c_auto  ya tiene 1 pedido done en 90 días  → necesita 2 más para ALTO
  INSERT INTO kanban_cards
    (id, tenant_id, external_client_id, assigned_user_id, status, origin, type, is_blocked, stock_decremented, order_number, items, created_at, updated_at)
  VALUES
    (gen_random_uuid(), v_tenant, c_auto, v_op, 'done', 'manual', 'order', false, true,
     'ORD-S001',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 12, 'requestedQuantity', 12, 'isBlocked', false)),
     NOW() - INTERVAL '30 days', NOW() - INTERVAL '29 days'),
    (gen_random_uuid(), v_tenant, c_auto, v_op, 'done', 'manual', 'order', false, true,
     'ORD-S002',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 8, 'requestedQuantity', 8, 'isBlocked', false)),
     NOW() - INTERVAL '15 days', NOW() - INTERVAL '14 days');

  -- c_taller ya tiene 1 pedido done en 90 días → MEDIO ✓ (del seed base: k3)
  -- c_moto  ya tiene 1 pedido done en 90 días  → MEDIO ✓ (del seed base: k5)

  -- Nuevos clientes — ALTO (3 pedidos cada uno)
  INSERT INTO kanban_cards
    (id, tenant_id, external_client_id, assigned_user_id, status, origin, type, is_blocked, stock_decremented, order_number, items, created_at, updated_at)
  VALUES
    -- c_gdl1 → ALTO
    (gen_random_uuid(), v_tenant, c_gdl1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S010',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 24, 'requestedQuantity', 24, 'isBlocked', false)),
     NOW() - INTERVAL '70 days', NOW() - INTERVAL '69 days'),
    (gen_random_uuid(), v_tenant, c_gdl1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S011',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 18, 'requestedQuantity', 18, 'isBlocked', false)),
     NOW() - INTERVAL '40 days', NOW() - INTERVAL '39 days'),
    (gen_random_uuid(), v_tenant, c_gdl1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S012',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 30, 'requestedQuantity', 30, 'isBlocked', false)),
     NOW() - INTERVAL '10 days', NOW() - INTERVAL '9 days'),

    -- c_zap2 → ALTO
    (gen_random_uuid(), v_tenant, c_zap2, v_op, 'done', 'api', 'order', false, true, 'ORD-S020',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 48, 'requestedQuantity', 48, 'isBlocked', false)),
     NOW() - INTERVAL '80 days', NOW() - INTERVAL '79 days'),
    (gen_random_uuid(), v_tenant, c_zap2, v_op, 'done', 'api', 'order', false, true, 'ORD-S021',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 36, 'requestedQuantity', 36, 'isBlocked', false)),
     NOW() - INTERVAL '45 days', NOW() - INTERVAL '44 days'),
    (gen_random_uuid(), v_tenant, c_zap2, v_op, 'done', 'api', 'order', false, true, 'ORD-S022',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 24, 'requestedQuantity', 24, 'isBlocked', false)),
     NOW() - INTERVAL '5 days', NOW() - INTERVAL '4 days'),

    -- c_tlaq1 → ALTO
    (gen_random_uuid(), v_tenant, c_tlaq1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S030',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 20, 'requestedQuantity', 20, 'isBlocked', false)),
     NOW() - INTERVAL '75 days', NOW() - INTERVAL '74 days'),
    (gen_random_uuid(), v_tenant, c_tlaq1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S031',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 16, 'requestedQuantity', 16, 'isBlocked', false)),
     NOW() - INTERVAL '50 days', NOW() - INTERVAL '49 days'),
    (gen_random_uuid(), v_tenant, c_tlaq1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S032',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 28, 'requestedQuantity', 28, 'isBlocked', false)),
     NOW() - INTERVAL '20 days', NOW() - INTERVAL '19 days'),

    -- c_ton1 → ALTO
    (gen_random_uuid(), v_tenant, c_ton1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S040',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 12, 'requestedQuantity', 12, 'isBlocked', false)),
     NOW() - INTERVAL '85 days', NOW() - INTERVAL '84 days'),
    (gen_random_uuid(), v_tenant, c_ton1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S041',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 24, 'requestedQuantity', 24, 'isBlocked', false)),
     NOW() - INTERVAL '55 days', NOW() - INTERVAL '54 days'),
    (gen_random_uuid(), v_tenant, c_ton1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S042',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 18, 'requestedQuantity', 18, 'isBlocked', false)),
     NOW() - INTERVAL '25 days', NOW() - INTERVAL '24 days'),

    -- Nuevos clientes — MEDIO (1 pedido cada uno)
    (gen_random_uuid(), v_tenant, c_gdl3, v_op, 'done', 'manual', 'order', false, true, 'ORD-S050',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 10, 'requestedQuantity', 10, 'isBlocked', false)),
     NOW() - INTERVAL '60 days', NOW() - INTERVAL '59 days'),

    (gen_random_uuid(), v_tenant, c_zap1, v_op, 'done', 'api', 'order', false, true, 'ORD-S060',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 20, 'requestedQuantity', 20, 'isBlocked', false)),
     NOW() - INTERVAL '45 days', NOW() - INTERVAL '44 days'),

    (gen_random_uuid(), v_tenant, c_tlaq3, v_op, 'done', 'manual', 'order', false, true, 'ORD-S070',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 15, 'requestedQuantity', 15, 'isBlocked', false)),
     NOW() - INTERVAL '30 days', NOW() - INTERVAL '29 days'),

    (gen_random_uuid(), v_tenant, c_ton3, v_op, 'done', 'manual', 'order', false, true, 'ORD-S080',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 8, 'requestedQuantity', 8, 'isBlocked', false)),
     NOW() - INTERVAL '20 days', NOW() - INTERVAL '19 days'),

    (gen_random_uuid(), v_tenant, c_tlaj1, v_op, 'done', 'manual', 'order', false, true, 'ORD-S090',
     jsonb_build_array(jsonb_build_object('itemId', i_ace4t::text, 'name', 'Aceite 4T Sintético 1L', 'quantity', 6, 'requestedQuantity', 6, 'isBlocked', false)),
     NOW() - INTERVAL '10 days', NOW() - INTERVAL '9 days');

  -- c_lubri, c_gdl2, c_zap3, c_tlaq2, c_ton2, c_tlaj2, c_tlaj3 → BAJO (sin pedidos done en 90 días)
  -- No se insertan pedidos para ellos.

END $$;

COMMIT;
