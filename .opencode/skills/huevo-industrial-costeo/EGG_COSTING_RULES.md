# Norma Obligatoria de Costeo Real Unificado — Huevo Industrial (SIPEWEB)

Todo módulo, sub-módulo, endpoint, reporte o pantalla perteneciente a **Huevo Industrial** (Recepción MP, Baja de Tarimas y Mermas, Producción, Pasteurización, Remanentes, Empaque, Calidad, Contenedores de Frío, Costos y Mantenimiento, Costeo por Libra, Despacho/Rentabilidad) **DEBE** cumplir estrictamente esta norma para garantizar que el costo de cada producción y el costo por libra sea siempre exacto, auditable y congruente en todo el sistema.

---

## 1. Fuente Única de Verdad (Single Source of Truth)

1. **Motor Único de Cálculo**: [`server/src/services/eggIndustrial/batchCosting.service.js`](../../../server/src/services/eggIndustrial/batchCosting.service.js).
   - Exporta `recalculateCompanyBatchCosts`, `recalculateBatchCost`, `recalculateBatchesForRawMaterial`, `getBatchCostBreakdown` y `getPeriodShellShrinkageStats`.
2. **Tabla Consolidada Persistente**: `egg_industrial_costs` con índice único `uq_egg_ind_costs_company_batch (company_id, batch_id)`.
   - Ningún lote puede tener filas duplicadas en `egg_industrial_costs`.
   - La columna legacy `total_cost` (`STORED GENERATED`) se mantiene intacta por compatibilidad, pero el costo real consolidado oficial vive en:
     - `raw_material_cost`
     - `packaging_materials_cost`
     - `diesel_cost`, `electricity_cost`, `water_cost`, `chemicals_cip_cost`, `quality_tests_cost`
     - `labor_cost` (MOD)
     - `gif_allocated_cost` (GIF)
     - `extra_variable_cost` (costos variables manuales)
     - `shell_shrinkage_cost` y `shell_shrinkage_lbs` (merma de huevo en cáscara absorbida)
     - `grand_total_cost`
     - `net_sellable_lbs`
     - `cost_per_lb_base`, `shrinkage_impact_per_lb`, `real_cost_per_lb`
     - `last_recalculated_at`
3. **Métrica Única de Huevo en Cáscara**: `getRealRawEggMetrics(companyId)` en `eggCostsSync.service.js`.
   - **PROHIBIDO** hardcodear pesos de caja inconsistentes (`43.5`, `46`) o precios de caja ad-hoc en otros módulos; siempre consultar `getRealRawEggMetrics(companyId)` (fallback estándar `47.88 lbs/caja`).

---

## 2. Fórmula Contable Oficial por Lote de Producción

1. **Denominador Real (`net_sellable_lbs`)**:
   - Si el lote tiene envasado real registrado (`SUM(egg_packaging_records.total_batch_weight_lbs) > 0`), la base son las **libras realmente envasadas**.
   - Si aún no tiene empaque registrado, la base es `MAX(yield_liquid_lbs - merma_proceso_no_cascaron, 0)`.
2. **Materia Prima (`raw_material_cost`)**:
   - Costo por libra de entrada = `real_box_cost / avg_lbs_per_box`.
   - En corridas con **co-productos** (`parent_batch_id` / `is_coproduct = 1`, ej. separación Yema + Clara), el costo total de la materia prima compartida se prorratea entre los lotes del grupo según su proporción de `net_sellable_lbs`. **NUNCA duplicar la MP en co-productos.**
3. **Empaque Real (`packaging_materials_cost`)**:
   - Suma exacta de `units_packaged × costo_unitario(presentation)` desde `egg_costing_packaging` (recipiente + tapa + liner + etiqueta).
4. **Absorción de Merma de Huevo en Cáscara (`shell_shrinkage_cost` y `shell_shrinkage_lbs`)**:
   - Solo aplican bajas activas clasificadas como pérdida real: `reason_type = 'merma_dano'` y `status = 'activo'` en `egg_raw_material_writeoffs`.
   - Las bajas comerciales (`venta_factura`) o donaciones (`donacion`) **NO** encarecen el costo de producción.
   - **Asignación directa por lote de MP**: si el `raw_material_id` ya fue consumido por lotes de producción (`batch_raw_materials`), la pérdida en USD y lbs se absorbe proporcionalmente en esos lotes (sin duplicar en co-productos).
   - **Bolsa mensual (`YYYY-MM`)**: si la merma corresponde a un lote de MP que aún no entra a producción, se absorbe en los lotes producidos en ese mismo mes proporcionalmente a sus `net_sellable_lbs`.
   - **Cero doble conteo**: una misma merma jamás entra en asignación directa y bolsa mensual simultáneamente.
5. **Costos Variables Manuales (`extra_variable_cost`)**:
   - Se excluyen explícitamente los 3 conceptos autogenerados (`AUTO_CONCEPT_MP`, `AUTO_CONCEPT_PKG`, `AUTO_CONCEPT_SHRINKAGE`) en `egg_batch_variable_costs` para evitar doble conteo.
6. **Consolidación y Costo por Libra**:
   - `grand_total_cost = raw_material_cost + packaging_materials_cost + diesel + electricity + water + cip + quality + labor + gif_allocated_cost + extra_variable_cost + shell_shrinkage_cost`
   - `cost_per_lb_base = (grand_total_cost - shell_shrinkage_cost) / net_sellable_lbs`
   - `shrinkage_impact_per_lb = shell_shrinkage_cost / net_sellable_lbs`
   - `real_cost_per_lb = grand_total_cost / net_sellable_lbs`

---

## 3. Triggers Obligatorios de Recálculo Automático

Toda operación de escritura en Huevo Industrial que impacte entradas, mermas, rendimientos, empaques o tarifas **DEBE** invocar el recálculo inmediatamente después de `commit` (dentro de un `try/catch` no fatal para no revertir transacciones ya confirmadas):

| Módulo / Evento | Operación | Trigger Obligatorio |
| --- | --- | --- |
| **Producción** | Crear lote (`createProductionBatch`) | `recalculateBatchCost(companyId, batchId)` |
| **Producción** | Agregar tarimas (`addTarimasToBatch`) | `recalculateBatchCost(companyId, batchId)` |
| **Producción** | Cerrar pasteurización (`closePasteurization`) | `recalculateBatchCost(companyId, batchId)` |
| **Producción** | Completar / corregir balance (`completeProductionBatch`) | `recalculateBatchCost(companyId, batchId)` |
| **Producción** | Registrar / editar / eliminar merma (`egg_batch_waste_logs`) | `recalculateBatchCost(companyId, batchId)` |
| **Producción** | Eliminar lote (`deleteProductionBatch`) | `DELETE FROM egg_industrial_costs WHERE batch_id = ?` |
| **Empaque** | Crear / editar / eliminar registro (`egg_packaging_records`) | `recalculateBatchCost(companyId, batchId)` |
| **Empaque** | Cerrar o reabrir envasado (`closeBatchPackaging`, `reopenBatchPackaging`) | `recalculateBatchCost(companyId, batchId)` |
| **Baja de Tarimas / Merma Cáscara** | Registrar o revertir merma (`reason_type = 'merma_dano'`) | `recalculateBatchesForRawMaterial(companyId, rawMaterialId, referenceDate)` |
| **Costos por Lote** | Agregar / eliminar costo variable manual (`egg_batch_variable_costs`) | `recalculateBatchCost(companyId, batchId)` |
| **Costeo por Libra** | Editar config de planta, químicos CIP, empaques o sincronizar compras | `recalculateCompanyBatchCosts(companyId)` |
| **Cualquier módulo nuevo** | Nuevo registro de pérdida, reproceso, aditivo, insumo o gasto directo | Integrar obligatoriamente con `batchCosting.service.js` |

---

## 4. Simulador, Reportes y Frontend

1. **APIs de Costeo por Libra**:
   - `getActualOperationalCost` y `getCostingHistory` deben leer los totales consolidados de `egg_industrial_costs` + `getPeriodShellShrinkageStats`, nunca fórmulas paralelas desconectadas.
   - `calculateDynamicCost` debe incluir `shell_shrinkage_pct` y `process_loss_pct` usando el impacto económico `mpCost * (s / (1 - s))`.
2. **Prohibición de Fórmulas Ad-Hoc en Frontend**:
   - Queda estrictamente prohibido calcular costos por lote en React con sumas locales de conceptos fijos genéricos (`getTotalFixedCost() + varTotal`).
   - Las pantallas deben consumir `batch.cost_summary` (en listados) o `cost_breakdown` (en detalle de etapas / `BatchRealCostCard.jsx`).
3. **Transparencia Visual y Seguridad (`view_amounts`)**:
   - Todos los montos deben renderizarse con `<Money value={...} />` (y `digits={4}` para tarifas `$/lb`) y entradas monetarias con `<MoneyInput />`.
   - Siempre desglosar visualmente el impacto de merma (`+$X.XXXX/lb merma`) separado del costo base de producción para trazabilidad gerencial.
