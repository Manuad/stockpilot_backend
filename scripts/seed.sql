-- =============================================================================
-- SEED — Distribuidora Aceites Moto (tenant: 0f3fa9f6-48ce-4669-9e63-3920c46a7603)
-- Usuarios ya existentes:
--   super_admin : superadmin@aceites-test.com  (id: a11fc263-7d11-4ece-a354-0eadc07915f7)
--   admin       : admin@aceites-test.com        (id: a6a990c9-758c-4bb9-820a-803988f6fe32)
--   operativo   : operativo@aceites-test.com    (id: 92adcc3a-ecb7-487e-ba8b-2d89bcc1deb5)
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Variables de tenant
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_tenant   UUID := '0f3fa9f6-48ce-4669-9e63-3920c46a7603';
  v_sa       UUID := 'a11fc263-7d11-4ece-a354-0eadc07915f7';  -- super_admin
  v_admin    UUID := 'a6a990c9-758c-4bb9-820a-803988f6fe32';  -- admin
  v_op       UUID := '92adcc3a-ecb7-487e-ba8b-2d89bcc1deb5';  -- operativo

  -- inventory item UUIDs
  i_ace4t    UUID := gen_random_uuid();
  i_20w50    UUID := gen_random_uuid();
  i_semisyn  UUID := gen_random_uuid();
  i_80w90    UUID := gen_random_uuid();
  i_iso46    UUID := gen_random_uuid();
  i_10w30    UUID := gen_random_uuid();
  i_litiogr  UUID := gen_random_uuid();
  i_atf      UUID := gen_random_uuid();
  i_frenos   UUID := gen_random_uuid();
  i_compr    UUID := gen_random_uuid();

  -- external client UUIDs
  c_refac    UUID := gen_random_uuid();  -- Refaccionaria Martínez
  c_taller   UUID := gen_random_uuid();  -- Taller Pérez Hermanos
  c_auto     UUID := gen_random_uuid();  -- Auto Express GDL
  c_moto     UUID := gen_random_uuid();  -- Motopartes del Norte
  c_lubri    UUID := gen_random_uuid();  -- Lubricentro Central

  -- api token UUIDs
  t_refac    UUID := gen_random_uuid();
  t_taller   UUID := gen_random_uuid();
  t_auto     UUID := gen_random_uuid();

  -- kanban card UUIDs
  k1 UUID := gen_random_uuid();
  k2 UUID := gen_random_uuid();
  k3 UUID := gen_random_uuid();
  k4 UUID := gen_random_uuid();
  k5 UUID := gen_random_uuid();
  k6 UUID := gen_random_uuid();
  k7 UUID := gen_random_uuid();
  k8 UUID := gen_random_uuid();
  k9 UUID := gen_random_uuid();
  k10 UUID := gen_random_uuid();
  k11 UUID := gen_random_uuid();
  k12 UUID := gen_random_uuid();

BEGIN

  -- =========================================================================
  -- 1. INVENTARIO — 10 artículos con niveles variados
  -- =========================================================================
  INSERT INTO inventory_items
    (id, tenant_id, sku, name, description, quantity, warning_threshold, critical_threshold, safe_threshold, alert_status)
  VALUES
    -- Stock normal
    (i_ace4t,   v_tenant, 'ACE-001', 'Aceite 4T Sintético 1L',          'Motor 4 tiempos full-synthetic SAE 10W-40',    320, 50, 20, 30, NULL),
    (i_semisyn, v_tenant, 'ACE-003', 'Aceite Semi-Sintético 4T 1L',      'Motor 4 tiempos semi-synthetic SAE 20W-50',    185, 40, 15, 25, NULL),
    (i_10w30,   v_tenant, 'ACE-006', 'Aceite Motor 10W-30 4L',           'Gasolina multimonca API SN/CF',                 96, 30, 10, 15, NULL),
    (i_atf,     v_tenant, 'ACE-008', 'Aceite ATF Dexron VI 1L',          'Transmisión automática Dexron VI',              72, 25,  8, 12, NULL),
    (i_frenos,  v_tenant, 'ACE-009', 'Líquido de Frenos DOT 4 500ml',    'Alto punto de ebullición 260°C',                58, 20,  6, 10, NULL),

    -- Stock en warning (qty <= warning_threshold)
    (i_20w50,   v_tenant, 'ACE-002', 'Aceite Motor 20W-50 4L',           'Clásico mineral alta viscosidad',               18, 25, 10, 12, 'warning'),
    (i_80w90,   v_tenant, 'ACE-004', 'Aceite Transmisión 80W-90 1L',     'Caja manual GL-4',                              14, 20,  8, 10, 'warning'),

    -- Stock en critical (qty <= critical_threshold)
    (i_iso46,   v_tenant, 'ACE-005', 'Aceite Hidráulico ISO 46 5L',      'Hidráulico industrial anti-desgaste',            7, 20,  8, 10, 'critical'),
    (i_compr,   v_tenant, 'ACE-010', 'Aceite Compresor ISO 32 1L',       'Lubricante compresor de aire',                   4, 15,  5,  8, 'critical'),

    -- Sin movimiento (stock OK pero sin pedidos en >30 días, se ve en la query)
    (i_litiogr, v_tenant, 'ACE-007', 'Grasa Litio Multipropósito 1kg',   'Grasa blanca multiuso NLGI 2',                  43, 15,  5, 10, NULL);

  -- =========================================================================
  -- 2. CLIENTES EXTERNOS — 5 clientes con distintos perfiles
  -- =========================================================================
  INSERT INTO external_clients
    (id, tenant_id, name, rfc, cfdi_use, fiscal_regime, fiscal_address, email, phone_1, payment_mode, is_active)
  VALUES
    (c_refac,  v_tenant, 'Refaccionaria Martínez S.A.',    'MAXR850312HJ3', 'G03', '601',
     'Av. Industria 450, Guadalajara, JAL 44900',
     'compras@refac-martinez.com.mx', '33-1234-5678', 'credit',  true),

    (c_taller, v_tenant, 'Taller Pérez Hermanos',          'PEHJ780901AA1', 'G03', '612',
     'Calle Mecánica 12, Zapopan, JAL 45010',
     'taller.perez@gmail.com', '33-8765-4321', 'prepaid', true),

    (c_auto,   v_tenant, 'Auto Express GDL S. de R.L.',    'AEG120405MN8', 'G03', '601',
     'Blvd. Vallarta 3250, Guadalajara, JAL 44690',
     'pedidos@autoexpress-gdl.com', '33-5555-0001', 'credit',  true),

    (c_moto,   v_tenant, 'Motopartes del Norte S.A.',      'MNO930715KK2', 'G03', '601',
     'Periférico Norte 1100, Tlaquepaque, JAL 45580',
     'compras@motopartes.mx', '33-5555-0002', 'prepaid', true),

    (c_lubri,  v_tenant, 'Lubricentro Central',             'LUBC950203PP5', 'G03', '612',
     'Av. Patria 890, Zapopan, JAL 45030',
     'info@lubricentro.com', '33-5555-0003', 'prepaid', true);

  -- =========================================================================
  -- 3. API TOKENS — tokens para los 3 clientes que usan la API B2B
  -- =========================================================================
  INSERT INTO api_tokens
    (id, tenant_id, external_client_id, token_hash, status)
  VALUES
    (t_refac,  v_tenant, c_refac, encode(sha256(('tok-refac-'  || t_refac::text)::bytea), 'hex'), 'active'),
    (t_taller, v_tenant, c_taller, encode(sha256(('tok-taller-' || t_taller::text)::bytea), 'hex'), 'active'),
    (t_auto,   v_tenant, c_auto,  encode(sha256(('tok-auto-'   || t_auto::text)::bytea), 'hex'),  'paused');

  -- =========================================================================
  -- 4. KANBAN CARDS — 12 tarjetas en distintos estados y columnas
  --    Spread temporal: últimos 45 días para que el dashboard tenga historia
  --    order_number format: ORD-001 a ORD-012
  -- =========================================================================

  -- ---- Done (mes actual) — contribuyen al dashboard de métricas ----
  INSERT INTO kanban_cards
    (id, tenant_id, external_client_id, assigned_user_id, status, origin, type,
     is_blocked, stock_decremented, order_number, items, created_at, updated_at)
  VALUES
  (k1, v_tenant, c_refac, v_op, 'done', 'api', 'order', false, true,
   'ORD-001',
   jsonb_build_array(
     jsonb_build_object('itemId', i_ace4t::text,   'name', 'Aceite 4T Sintético 1L',     'quantity', 24, 'requestedQuantity', 24, 'isBlocked', false),
     jsonb_build_object('itemId', i_semisyn::text, 'name', 'Aceite Semi-Sintético 4T 1L','quantity', 12, 'requestedQuantity', 12, 'isBlocked', false)
   ),
   NOW() - INTERVAL '25 days', NOW() - INTERVAL '24 days'),

  (k2, v_tenant, c_refac, v_op, 'done', 'api', 'order', false, true,
   'ORD-002',
   jsonb_build_array(
     jsonb_build_object('itemId', i_20w50::text,   'name', 'Aceite Motor 20W-50 4L',     'quantity', 18, 'requestedQuantity', 18, 'isBlocked', false),
     jsonb_build_object('itemId', i_atf::text,     'name', 'Aceite ATF Dexron VI 1L',    'quantity',  6, 'requestedQuantity',  6, 'isBlocked', false)
   ),
   NOW() - INTERVAL '20 days', NOW() - INTERVAL '19 days'),

  (k3, v_tenant, c_taller, v_op, 'done', 'manual', 'order', false, true,
   'ORD-003',
   jsonb_build_array(
     jsonb_build_object('itemId', i_ace4t::text,   'name', 'Aceite 4T Sintético 1L',     'quantity', 36, 'requestedQuantity', 36, 'isBlocked', false),
     jsonb_build_object('itemId', i_frenos::text,  'name', 'Líquido de Frenos DOT 4',    'quantity',  8, 'requestedQuantity',  8, 'isBlocked', false)
   ),
   NOW() - INTERVAL '18 days', NOW() - INTERVAL '17 days'),

  (k4, v_tenant, c_auto, v_admin, 'done', 'api', 'order', false, true,
   'ORD-004',
   jsonb_build_array(
     jsonb_build_object('itemId', i_semisyn::text, 'name', 'Aceite Semi-Sintético 4T 1L','quantity', 48, 'requestedQuantity', 48, 'isBlocked', false),
     jsonb_build_object('itemId', i_80w90::text,   'name', 'Aceite Transmisión 80W-90',  'quantity', 10, 'requestedQuantity', 10, 'isBlocked', false)
   ),
   NOW() - INTERVAL '15 days', NOW() - INTERVAL '14 days'),

  (k5, v_tenant, c_moto, v_op, 'done', 'manual', 'order', false, true,
   'ORD-005',
   jsonb_build_array(
     jsonb_build_object('itemId', i_ace4t::text,   'name', 'Aceite 4T Sintético 1L',     'quantity', 60, 'requestedQuantity', 60, 'isBlocked', false)
   ),
   NOW() - INTERVAL '12 days', NOW() - INTERVAL '11 days'),

  (k6, v_tenant, c_refac, v_op, 'done', 'api', 'order', false, true,
   'ORD-006',
   jsonb_build_array(
     jsonb_build_object('itemId', i_10w30::text,   'name', 'Aceite Motor 10W-30 4L',     'quantity', 20, 'requestedQuantity', 20, 'isBlocked', false),
     jsonb_build_object('itemId', i_iso46::text,   'name', 'Aceite Hidráulico ISO 46 5L','quantity', 10, 'requestedQuantity', 10, 'isBlocked', false)
   ),
   NOW() - INTERVAL '8 days', NOW() - INTERVAL '7 days'),

  -- ---- Done (mes anterior) — para comparativa de dashboard ----
  (k7, v_tenant, c_refac, v_op, 'done', 'api', 'order', false, true,
   'ORD-007',
   jsonb_build_array(
     jsonb_build_object('itemId', i_ace4t::text,   'name', 'Aceite 4T Sintético 1L',     'quantity', 30, 'requestedQuantity', 30, 'isBlocked', false)
   ),
   NOW() - INTERVAL '38 days', NOW() - INTERVAL '37 days'),

  (k8, v_tenant, c_auto, v_admin, 'done', 'api', 'order', false, true,
   'ORD-008',
   jsonb_build_array(
     jsonb_build_object('itemId', i_semisyn::text, 'name', 'Aceite Semi-Sintético 4T 1L','quantity', 24, 'requestedQuantity', 24, 'isBlocked', false),
     jsonb_build_object('itemId', i_atf::text,     'name', 'Aceite ATF Dexron VI 1L',    'quantity', 12, 'requestedQuantity', 12, 'isBlocked', false)
   ),
   NOW() - INTERVAL '35 days', NOW() - INTERVAL '34 days'),

  -- ---- En progreso: backlog, new, todo ----
  (k9, v_tenant, c_taller, v_op, 'todo', 'manual', 'order', false, false,
   'ORD-009',
   jsonb_build_array(
     jsonb_build_object('itemId', i_ace4t::text,   'name', 'Aceite 4T Sintético 1L',     'quantity', 24, 'requestedQuantity', 24, 'isBlocked', false),
     jsonb_build_object('itemId', i_frenos::text,  'name', 'Líquido de Frenos DOT 4',    'quantity',  4, 'requestedQuantity',  4, 'isBlocked', false)
   ),
   NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day'),

  (k10, v_tenant, c_moto, NULL, 'new', 'api', 'order', false, false,
   'ORD-010',
   jsonb_build_array(
     jsonb_build_object('itemId', i_semisyn::text, 'name', 'Aceite Semi-Sintético 4T 1L','quantity', 12, 'requestedQuantity', 12, 'isBlocked', false),
     jsonb_build_object('itemId', i_10w30::text,   'name', 'Aceite Motor 10W-30 4L',     'quantity',  8, 'requestedQuantity',  8, 'isBlocked', false)
   ),
   NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day'),

  (k11, v_tenant, c_lubri, NULL, 'backlog', 'api', 'order', false, false,
   'ORD-011',
   jsonb_build_array(
     jsonb_build_object('itemId', i_iso46::text,   'name', 'Aceite Hidráulico ISO 46 5L','quantity',  6, 'requestedQuantity', 15, 'isBlocked', true),
     jsonb_build_object('itemId', i_compr::text,   'name', 'Aceite Compresor ISO 32 1L', 'quantity',  0, 'requestedQuantity',  8, 'isBlocked', true)
   ),
   NOW() - INTERVAL '4 hours', NOW() - INTERVAL '4 hours'),

  -- ---- Bloqueado (backlog, is_blocked=true) — stock crítico insuficiente ----
  (k12, v_tenant, c_refac, NULL, 'backlog', 'api', 'order', true, false,
   'ORD-012',
   jsonb_build_array(
     jsonb_build_object('itemId', i_20w50::text,   'name', 'Aceite Motor 20W-50 4L',     'quantity',  0, 'requestedQuantity', 30, 'isBlocked', true)
   ),
   NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours');

  -- =========================================================================
  -- 5. AUDIT LOG — trazabilidad de las acciones clave
  -- =========================================================================
  INSERT INTO audit_log (tenant_id, actor_id, action, payload, created_at)
  VALUES
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-001','quantity',200,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-002','quantity', 50,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-003','quantity',200,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-004','quantity', 40,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-005','quantity', 30,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-006','quantity',120,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-007','quantity', 50,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-008','quantity', 80,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-009','quantity', 70,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_sa,    'INVENTORY_ENTRY',     jsonb_build_object('sku','ACE-010','quantity', 20,'note','Carga inicial'), NOW() - INTERVAL '30 days'),
    (v_tenant, v_op,    'KANBAN_STATUS_CHANGE', jsonb_build_object('cardId',k1::text,'from','new','to','done'),           NOW() - INTERVAL '24 days'),
    (v_tenant, v_op,    'KANBAN_STATUS_CHANGE', jsonb_build_object('cardId',k2::text,'from','new','to','done'),           NOW() - INTERVAL '19 days'),
    (v_tenant, v_op,    'KANBAN_STATUS_CHANGE', jsonb_build_object('cardId',k3::text,'from','todo','to','done'),          NOW() - INTERVAL '17 days'),
    (v_tenant, v_admin, 'KANBAN_STATUS_CHANGE', jsonb_build_object('cardId',k4::text,'from','todo','to','done'),          NOW() - INTERVAL '14 days'),
    (v_tenant, v_op,    'KANBAN_STATUS_CHANGE', jsonb_build_object('cardId',k5::text,'from','todo','to','done'),          NOW() - INTERVAL '11 days'),
    (v_tenant, v_op,    'KANBAN_STATUS_CHANGE', jsonb_build_object('cardId',k6::text,'from','new','to','done'),           NOW() - INTERVAL '7 days');

END $$;

COMMIT;
