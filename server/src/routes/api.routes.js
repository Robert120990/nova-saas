const express = require('express');
const router = express.Router();
const { verifyToken, checkPermission, checkRole } = require('../middlewares/auth');
const tenantMiddleware = require('../middlewares/tenant');
const idempotencyMiddleware = require('../middlewares/idempotency.middleware');
const upload = require('../config/upload');
const multer = require('multer');
const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const validate = require('../middlewares/validate.middleware');
const {
    categorySchema,
    categoryUpdateSchema,
    sellerSchema,
    sellerUpdateSchema,
    productSchema,
    productUpdateSchema,
    customerSchema,
    customerUpdateSchema,
    providerSchema,
    providerUpdateSchema
} = require('../schemas/catalogSchemas');
const {
    customerFleetCreateSchema,
    customerFleetUpdateSchema
} = require('../schemas/customerFleetSchemas');
const {
    companyCreateSchema,
    companyUpdateSchema,
    branchCreateSchema,
    branchUpdateSchema
} = require('../schemas/companySchemas');
const {
    userCreateSchema,
    userUpdateSchema,
    userProfileSchema,
    userAccessSchema,
    bulkAccessSchema,
    cloneAccessSchema,
    bulkUpdateRoleSchema,
    bulkDeleteAccessSchema,
    roleCreateSchema,
    roleUpdateSchema
} = require('../schemas/securitySchemas');
const {
    agreementSchema,
    crmSettingsSchema,
    quotationCreateSchema,
    quotationUpdateSchema,
    quotationStatusSchema,
    userSignatureSchema,
    quotationEmailSchema
} = require('../schemas/crmSchemas');
const {
    accountTypeSchema,
    accountTypeUpdateSchema,
    entryTypeSchema,
    entryTypeUpdateSchema,
    accountSchema,
    accountUpdateSchema,
    entrySchema,
    entryUpdateSchema,
    accountingCorrelativosSchema,
    accountingRenumberSchema
} = require('../schemas/accountingSchemas');
const {
    empleadoSchema,
    empleadoUpdateSchema,
    accionPersonalSchema,
    accionPersonalUpdateSchema,
    planillaVacacionesSchema,
    planillaVacacionesUpdateSchema,
    planillaAguinaldosSchema,
    rhDescuentoSchema,
    rhDescuentoProgramadoSchema,
    rhEmpleadoDescuentoSchema,
    contratoLaboralSchema,
    contratoLaboralUpdateSchema
} = require('../schemas/rhSchemas');
const {
    pozoServicioSchema,
    pozoServicioUpdateSchema,
    pozoDespachoSchema,
    pozoDespachoUpdateSchema,
    pozoCorteSchema,
    pozoCorteOdometroSchema,
    pozoEntregaEfectivoSchema,
    pozoEntregaEfectivoUpdateSchema,
    pozoCuotaSchema,
    pozoCuotaUpdateSchema
} = require('../schemas/pozoSchemas');
const {
    inventoryTransferSchema,
    inventoryPhysicalSchema,
    inventoryMotivoSchema,
    inventoryMotivoUpdateSchema,
    inventoryAdjustmentSchema,
    inventoryAdjustmentUpdateSchema
} = require('../schemas/inventorySchemas');
const {
    purchaseCreateSchema,
    purchaseUpdateSchema,
    purchaseCheckSchema,
    purchaseCheckUpdateSchema,
    purchaseCheckConfigSchema,
    quedanSchema,
    quedanUpdateSchema
} = require('../schemas/purchaseSchemas');
const {
    cxpPaymentSchema,
    cxpPaymentUpdateSchema
} = require('../schemas/cxpSchemas');
const {
    cxcPaymentSchema,
    cxcPaymentUpdateSchema
} = require('../schemas/cxcSchemas');
const {
    expenseCreateSchema,
    expenseUpdateSchema
} = require('../schemas/expenseSchemas');
const {
    gasDistributorSchema,
    gasDistributorUpdateSchema,
    gasIslandSchema,
    gasIslandUpdateSchema,
    gasNozzleSchema,
    gasNozzleUpdateSchema,
    gasTankSchema,
    gasTankUpdateSchema,
    gasDespachadorSchema,
    gasDespachadorUpdateSchema,
    gasDespachadorNozzlesSchema,
    gasPosTypeSchema,
    gasPosTypeUpdateSchema,
    gasExpenseCategorySchema,
    gasExpenseCategoryUpdateSchema,
    gasSettingsSchema
} = require('../schemas/gasCatalogSchemas');
const {
    gasAdvanceSchema,
    gasAdvanceUpdateSchema,
    gasTrupputSchema,
    gasTrupputUpdateSchema,
    gasRemesaDeliverySchema,
    gasRemesaDeliveryUpdateSchema,
    gasCouponLiquidationSchema,
    gasCouponLiquidationUpdateSchema
} = require('../schemas/gasOpsSchemas');
const {
    initCloseoutSchema,
    batchReadingsSchema,
    singleReadingUpdateSchema,
    singleTankReadingUpdateSchema,
    batchTankReadingsSchema,
    closeoutFechaTurnoSchema,
    closeoutExpensesSchema,
    closeoutRemesasSchema,
    closeoutCuponesSchema,
    closeoutDescuentosSchema,
    closeoutAdelantosSchema,
    closeoutTarjetasSchema,
    closeoutChequesSchema,
    closeoutCreditosSchema,
    closeoutValesSchema,
    closeoutAnticiposDespSchema,
    closeoutTrupputDespSchema,
    closeoutLubricantesSchema
} = require('../schemas/gasCloseoutSchemas');
const {
    saleCreateSchema,
    saleChangeShiftSchema,
    saleCustomerUpdateSchema,
    salesSettingsSchema,
    salesRemesaDeliverySchema,
    salesRemesaDeliveryUpdateSchema,
    salesTiendaRrsSchema,
    editDTEItemsSchema,
    dteRecalculatePreviewSchema,
    dteCorrectionSchema
} = require('../schemas/salesSchemas');
const {
    posSchema,
    posUpdateSchema,
    shiftOpenSchema,
    shiftArqueoSchema,
    shiftSellersUpdateSchema,
    shiftUpdateSchema
} = require('../schemas/shiftSchemas');
const {
    comboSchema,
    comboUpdateSchema,
    customerDiscountSchema,
    discountRuleSchema,
    discountRuleUpdateSchema,
    promotionSchema,
    promotionUpdateSchema
} = require('../schemas/promoSchemas');

// Import Controllers
const companyController = require('../controllers/company.controller');
const companyDteTestController = require('../controllers/companyDteTest.controller');
const branchController = require('../controllers/branch.controller');
const posController = require('../controllers/pos.controller');
const sellerController = require('../controllers/seller.controller');
const customerController = require('../controllers/customer.controller');
const categoryController = require('../controllers/category.controller');
const productController = require('../controllers/product.controller');
const userController = require('../controllers/user.controller');
const roleController = require('../controllers/role.controller');
const menuItemController = require('../controllers/menuItem.controller');
const providerController = require('../controllers/provider.controller');
const catalogController = require('../controllers/catalog.controller');
const smtpController = require('../controllers/smtp.controller');
const settingsController = require('../controllers/settings.controller');
const systemMetricsController = require('../controllers/systemMetrics.controller');
const aiRoutes = require('./ai.routes');
const tutorialController = require('../controllers/tutorial.controller');
const inventoryController = require('../controllers/inventory.controller');
const inventoryAdjustmentController = require('../controllers/inventoryAdjustment.controller');
const inventoryScanController = require('../controllers/inventoryScan.controller');
const purchaseController = require('../controllers/purchase.controller');
const salesController = require('../controllers/sales.controller');
const salesConfigController = require('../controllers/salesConfig.controller');
const comidaVistaController = require('../controllers/comidaVista.controller');
const tiendaVentasController = require('../controllers/tiendaVentas.controller');
const storeProfitabilityController = require('../controllers/storeProfitability.controller');
const topProductsReportController = require('../controllers/topProductsReport.controller');
const periodController = require('../controllers/period.controller');
const dashboardController = require('../controllers/dashboard.controller');
const shiftController = require('../controllers/shift.controller');
const comboController = require('../controllers/combo.controller');
const vatBooksController = require('../controllers/vatBooks.controller');
const vatDeclarationsController = require('../controllers/vatDeclarations.controller');
const vatHaciendaAnexosController = require('../controllers/vatHaciendaAnexos.controller');
const customerDiscountController = require('../controllers/customerDiscount.controller');
const customerBranchController = require('../controllers/customerBranch.controller');
const customerFleetController = require('../controllers/customerFleet.controller');
const discountRulesController = require('../controllers/discountRules.controller');
const promotionController = require('../controllers/promotion.controller');
const accountingController = require('../controllers/accounting.controller');
const accountingGenerationController = require('../controllers/accounting.generation.controller');
const accountingCloseoutsController = require('../controllers/accounting.closeouts.controller');
const accountingBankController = require('../controllers/accounting/accountingBank.controller');
const accountingCorrelativosController = require('../controllers/accounting.correlativos.controller');
const accountingReportsController = require('../controllers/accounting.reports.controller');
const accountingAuditController = require('../controllers/accounting/accountingAudit.controller');
const officeConnectionController = require('../controllers/officeConnection.controller');
const cxcController = require('../controllers/cxc.controller');
const expenseController = require('../controllers/expense.controller');
const documentValidator = require('../utils/documentValidator');
const taxRoutes = require('./tax.routes');
const auditController = require('../controllers/audit.controller');
const rhAfpController = require('../controllers/rhAfp.controller');
const rhCargoController = require('../controllers/rhCargo.controller');
const rhDescuentoController = require('../controllers/rhDescuentoProgramado.controller');
const rhDepartamentoController = require('../controllers/rhDepartamento.controller');
const rhAfpTasaController = require('../controllers/rhAfpTasa.controller');
const rhIsssTasaController = require('../controllers/rhIsssTasa.controller');
const rhRentaConfigController = require('../controllers/rhRentaConfig.controller');
const rhAguinaldoConfigController = require('../controllers/rhAguinaldoConfig.controller');
const rhSalarioMinimoController = require('../controllers/rhSalarioMinimo.controller');
const rhTipoContratoController = require('../controllers/rhTipoContrato.controller');
const rhEmpleadoController = require('../controllers/rhEmpleado.controller');
const rhConfigController = require('../controllers/rhConfig.controller');
const rhPlanillaVacacionesController = require('../controllers/rhPlanillaVacaciones.controller');
const rhPlanillaLiquidacionesController = require('../controllers/rhPlanillaLiquidaciones.controller');
const rhHonorariosController = require('../controllers/rhHonorarios.controller');
const rhPlanillaAguinaldosController = require('../controllers/rhPlanillaAguinaldos.controller');
const rhPlanillaQuincena25Controller = require('../controllers/rhPlanillaQuincena25.controller');
const rhCuentaPlanillaController = require('../controllers/rhCuentaPlanilla.controller');
const rhPlanillaController = require('../controllers/rhPlanilla.controller');
const rhReportesController = require('../controllers/rhReportes.controller');
const rhAccionPersonalController = require('../controllers/rhAccionPersonal.controller');
const rhContratoLaboralController = require('../controllers/rhContratoLaboral.controller');
const changelogController = require('../controllers/changelog.controller');
const crmAgreementsController = require('../controllers/crmAgreements.controller');
const crmQuotationController = require('../controllers/crmQuotation.controller');

// Gas Station Controllers
const gasDistributorController = require('../controllers/gasDistributor.controller');
const islandController = require('../controllers/island.controller');
const nozzleController = require('../controllers/nozzle.controller');
const tankController = require('../controllers/tank.controller');
const gasCloseoutController = require('../controllers/gasCloseout.controller');
const gasConfigController = require('../controllers/gasConfig.controller');
const gasDespachadorController = require('../controllers/gasDespachador.controller');
const gasPosTypeController = require('../controllers/gasPosType.controller');
const gasAdvanceController = require('../controllers/gasAdvance.controller');
const gasTrupputController = require('../controllers/gasTrupput.controller');
const gasOrderController = require('../controllers/gasOrder.controller');
const gasReporteController = require('../controllers/gasReporte.controller');
const gasRemesaDeliveryController = require('../controllers/gasRemesaDelivery.controller');
const gasCouponLiquidationController = require('../controllers/gasCouponLiquidation.controller');
const gasFusionController = require('../controllers/gasFusion.controller');
const salesRemesaDeliveryController = require('../controllers/salesRemesaDelivery.controller');
const pozoController = require('../controllers/pozo.controller');
const filproController = require('../controllers/filpro.controller');
const rhBiometricController = require('../controllers/rhBiometric.controller');
const energySystemController = require('../controllers/energySystem.controller');

// Notification Routes
const notificationRoutes = require('./notification.routes');
const whatsappRoutes = require('./whatsapp.routes');
const restaurantRoutes = require('./restaurant.routes');
const agentTaskRoutes = require('./agentTask.routes');
const ticketRoutes = require('./ticket.routes');
const printAgentController = require('../controllers/printAgent.controller');
const cctvController = require('../controllers/cctv.controller');
const sipeAgentController = require('../controllers/sipeAgent.controller');

// Public routes
router.get('/settings/public', settingsController.getPublicSettings);
router.get('/public/dte/:codigo/pdf', salesController.getPublicRTEE);
router.get('/public/dte/:codigo/info', salesController.getPublicDTEInfo);
router.get('/public/dte/:codigo/json', salesController.getPublicDTEJson);
router.get('/public/dte/:codigo/invalidation/pdf', salesController.getPublicInvalidationPDF);
router.get('/public/dte/:codigo/invalidation/json', salesController.getPublicInvalidationJson);
router.post('/public/dte/:codigo/send-email', salesController.sendPublicDTEEmail);
const requireLocalOrInternalKey = (req, res, next) => {
    const rawIp = String(req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
    const isLoopback = rawIp === '127.0.0.1' || rawIp === '::1';
    const internalKey = req.headers['x-internal-key'];
    const validKey = process.env.RESTART_KEY || process.env.JWT_SECRET;
    if (isLoopback || (validKey && internalKey === validKey)) {
        return next();
    }
    return res.status(403).json({ message: 'Acceso permitido únicamente para comunicación interna del servidor.' });
};
router.post('/internal/dte/notify-accepted', requireLocalOrInternalKey, salesController.notifyDTEAccepted);

// Public scan routes (no auth required - accessed via QR token)
router.get('/inventory/scan/:token', inventoryScanController.getScanSession);
router.post('/inventory/scan/:token/submit', inventoryScanController.submitScan);

// Public mobile DTE scan routes (accessed via QR scan from phone)
router.get('/public/scan-session/:sessionId', purchaseController.getScanSessionStatus);
router.post('/public/scan-session/:sessionId/upload', memoryUpload.single('file'), purchaseController.uploadMobileScan);

// Rutas de Agente Marcador Biométrico (autenticadas por x-agent-key)
router.post('/rh/biometric/sync', rhBiometricController.syncFromAgent);
router.post('/rh/biometric/heartbeat', rhBiometricController.heartbeatFromAgent);
router.get('/rh/biometric/agent-script', rhBiometricController.downloadAgentScriptByKey);

// Rutas públicas de Agente Local de Impresión POS (auto-actualización + QR local rápido)
router.get('/print-agent/version', printAgentController.getVersion);
router.get('/print-agent/script', printAgentController.downloadScript);
router.get('/print-agent/qr', printAgentController.generateQrPng);

// Rutas públicas de Conector Local CCTV (auto-actualización)
router.get('/cctv/agent/version', cctvController.getAgentVersion);
router.get('/cctv/agent/script', cctvController.downloadAgentScript);

// Rutas públicas de Agente Unificado SIPE (manifiesto y auto-actualización de núcleo y módulos)
router.get('/sipe-agent/manifest', sipeAgentController.getManifest);
router.get('/sipe-agent/script', sipeAgentController.downloadCoreScript);
router.get('/sipe-agent/module/:name', sipeAgentController.downloadModuleScript);

// Routes
router.use(verifyToken);

router.get('/test-db', async (req, res) => {
    try {
        const [rows] = await require('../config/db').query('SELECT 1 as test');
        res.json({ status: 'OK', data: rows });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/catalogs/departments', catalogController.getDepartments);
router.get('/catalogs/municipalities', catalogController.getMunicipalities);
router.get('/catalogs/actividades', catalogController.getActividades);
router.get('/catalogs/districts', catalogController.getDistritos);
router.get('/catalogs/status', catalogController.getCatalogStatus);
router.post('/catalogs/refresh', checkPermission('manage_companies'), catalogController.refreshCatalogs);
router.get('/catalogs/:table', catalogController.getGenericCatalog);

// New Global User Access Routes (After verifyToken but before tenantMiddleware)
router.get('/all-users', checkPermission('manage_user_access'), userController.getAllUsers);
router.get('/users/access-summary', checkPermission('manage_user_access'), userController.getAccessSummary);
router.post('/users/assign-access', checkPermission('manage_user_access'), validate(userAccessSchema), userController.assignCompanyAccess);
router.delete('/users/access/:userId/:companyId', checkPermission('manage_user_access'), userController.deleteCompanyAccess);
router.get('/users/companies-branches-tree', checkPermission('manage_user_access'), userController.getCompaniesWithBranchesTree);
router.post('/users/assign-access-bulk', checkPermission('manage_user_access'), validate(bulkAccessSchema), userController.assignBulkAccess);
router.post('/users/clone-access', checkPermission('manage_user_access'), validate(cloneAccessSchema), userController.cloneUserAccess);
router.post('/users/bulk-update-role', checkPermission('manage_user_access'), validate(bulkUpdateRoleSchema), userController.bulkUpdateRole);
router.post('/users/bulk-delete-access', checkPermission('manage_user_access'), validate(bulkDeleteAccessSchema), userController.bulkDeleteAccess);
router.get('/companies/modules-matrix', checkPermission('manage_companies'), companyController.getCompanyModulesMatrix);
router.put('/companies/:id/modules', checkPermission('manage_companies'), companyController.updateCompanyModules);
router.get('/companies', companyController.getCompanies);
router.post('/companies', checkPermission('manage_companies'), upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'certificate', maxCount: 1 }, { name: 'certificate_crt', maxCount: 1 }]), validate(companyCreateSchema), companyController.createCompany);
router.put('/companies/:id', checkPermission('manage_companies'), upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'certificate', maxCount: 1 }, { name: 'certificate_crt', maxCount: 1 }]), validate(companyUpdateSchema), companyController.updateCompany);
router.delete('/companies/:id', checkPermission('manage_companies'), companyController.deleteCompany);
router.get('/companies/:id/dte-tests/summary', checkPermission('manage_companies'), companyDteTestController.getTestSummary);
router.post('/companies/:id/dte-tests/emit-single', checkPermission('manage_companies'), companyDteTestController.emitSingleTest);
router.put('/companies/:id/dte-tests/sandbox-config', checkPermission('manage_companies'), upload.single('certificate_crt_test'), companyDteTestController.updateSandboxConfig);

router.get('/users', checkPermission('manage_users'), userController.getUsers);
router.post('/users', checkPermission('manage_users'), validate(userCreateSchema), userController.createUser);
router.put('/users/me', validate(userProfileSchema), userController.updateProfile);
router.put('/users/:id', checkPermission('manage_users'), validate(userUpdateSchema), userController.updateUser);
router.delete('/users/:id', checkPermission('manage_users'), userController.deleteUser);

// Connected users (before tenant for cross-branch visibility)
router.get('/users/connected', checkPermission('manage_connected_users'), userController.getConnectedSessions);
router.post('/users/sessions/:id/terminate', checkPermission('manage_connected_users'), userController.terminateSession);

// Changelog (global, no tenant scope)
router.get('/changelog', changelogController.getChangelog);

// System Metrics (Monitor del Servidor - global, no tenant scope)
const serverReadPermissions = ['manage_server_terminal', 'view_dashboard_server', 'view_server_metrics'];
router.get('/system/metrics', verifyToken, checkPermission(serverReadPermissions), systemMetricsController.getSystemMetrics);
router.get('/system/slow-queries', verifyToken, checkPermission(serverReadPermissions), systemMetricsController.getSlowQueries);
router.post('/system/slow-queries/reset', verifyToken, checkPermission('manage_server_terminal'), systemMetricsController.resetSlowQueries);
router.post('/system/trigger-deploy', verifyToken, checkPermission('manage_server_terminal'), systemMetricsController.triggerDeploy);

// Terminal & SSH (global server maintenance, protected by verifyToken & manage_server_terminal)
router.use('/terminal', require('./terminal.routes'));

// Descarga del paquete e instalador del Agente Local de Impresión POS (autenticado, sin tenant scope)
router.get('/print-agent/package.zip', printAgentController.downloadPackageZip);
router.get('/print-agent/file/:filename', printAgentController.downloadFile);

// Multi-tenant scoped routes
router.use(tenantMiddleware);
router.use(idempotencyMiddleware);
router.use(require('../middlewares/audit'));

// Purchase Period (Tenant scoped)
router.get('/period-purchases', periodController.getPurchasePeriod);
router.post('/period-purchases', periodController.savePurchasePeriod);

// Security (Roles & Users)
router.get('/roles', roleController.getRoles);
router.post('/roles', checkPermission('manage_roles'), validate(roleCreateSchema), roleController.createRole);
router.put('/roles/:id', checkPermission('manage_roles'), validate(roleUpdateSchema), roleController.updateRole);
router.delete('/roles/:id', checkPermission('manage_roles'), roleController.deleteRole);

// Menu Items (verifyToken y tenantMiddleware ya fueron aplicados)
router.get('/menu-items', menuItemController.getMenuItems);
router.get('/menu-items/permissions', menuItemController.getPermissions);
router.post('/menu-items', checkPermission('manage_menu'), menuItemController.createMenuItem);
router.put('/menu-items/reorder', checkPermission('manage_menu'), menuItemController.reorderMenuItems);
router.put('/menu-items/:id', checkPermission('manage_menu'), menuItemController.updateMenuItem);
router.delete('/menu-items/:id', checkPermission('manage_menu'), menuItemController.deleteMenuItem);

// Centro de Tutoriales Operativos (filtrados por rol y permisos + exportación PDF)
router.get('/tutorials', tutorialController.getTutorials);
router.get('/tutorials/pack/pdf', tutorialController.getTutorialPackPdf);
router.get('/tutorials/:slug/pdf', tutorialController.getTutorialPdf);

// Audit Log (Bitácora del Sistema)
router.get('/audit-log', auditController.getLogs);
router.get('/audit-log/types', auditController.getEntityTypes);
router.get('/audit-log/:id', auditController.getLogById);

// Branches
router.get('/branches', branchController.getBranches);
router.post('/branches', upload.single('logo'), validate(branchCreateSchema), branchController.createBranch);
router.put('/branches/:id', upload.single('logo'), validate(branchUpdateSchema), branchController.updateBranch);
router.delete('/branches/:id', branchController.deleteBranch);

// POS
router.get('/pos', posController.getPOS);
router.post('/pos', validate(posSchema), posController.createPOS);
router.put('/pos/:id', validate(posUpdateSchema), posController.updatePOS);
router.delete('/pos/:id', posController.deletePOS);

// Sellers
router.get('/sellers', sellerController.getSellers);
router.post('/sellers', validate(sellerSchema), sellerController.createSeller);
router.post('/sellers/login-pos', sellerController.loginPos);
router.put('/sellers/:id', validate(sellerUpdateSchema), sellerController.updateSeller);
router.delete('/sellers/:id', sellerController.deleteSeller);

// Customers
router.get('/customers', customerController.getCustomers);
router.get('/customers/reports/pdf', customerController.getCustomersReportPDF);
router.get('/customers/:id', customerController.getCustomerById);
router.post('/customers', validate(customerSchema), customerController.createCustomer);
router.put('/customers/:id', validate(customerUpdateSchema), customerController.updateCustomer);
router.delete('/customers/batch', checkPermission('manage_customers_batch_delete'), customerController.deleteBatchCustomers);
router.delete('/customers/:id', customerController.deleteCustomer);

// Customer Branches (Sucursales)
router.get('/customer-branches', customerBranchController.getBranches);
router.post('/customer-branches', customerBranchController.createBranch);
router.put('/customer-branches/:id', customerBranchController.updateBranch);
router.delete('/customer-branches/:id', customerBranchController.deleteBranch);

// Customer Fleets (Control de Flotas)
router.get('/customer-fleets', customerFleetController.getFleets);
router.post('/customer-fleets', validate(customerFleetCreateSchema), customerFleetController.createFleet);
router.put('/customer-fleets/:id', validate(customerFleetUpdateSchema), customerFleetController.updateFleet);
router.delete('/customer-fleets/:id', customerFleetController.deleteFleet);

// Providers
router.get('/providers', providerController.getProviders);
router.get('/providers/reports/pdf', providerController.getProvidersReportPDF);
router.post('/providers', validate(providerSchema), providerController.createProvider);
router.put('/providers/:id', validate(providerUpdateSchema), providerController.updateProvider);
router.patch('/providers/:id/credit-days', providerController.updateProviderCreditDays);
router.delete('/providers/:id', providerController.deleteProvider);

// Categories
router.get('/categories', categoryController.getCategories);
router.post('/categories', validate(categorySchema), categoryController.createCategory);
router.put('/categories/:id', validate(categoryUpdateSchema), categoryController.updateCategory);
router.delete('/categories/:id', categoryController.deleteCategory);

// Products
router.get('/products', productController.getProducts);
router.get('/products/price-analysis', productController.getPriceAnalysis);
router.post('/products/update-branch-price', productController.updateProductBranchPrice);
router.get('/products/fuel', productController.getFuelProducts);
router.patch('/products/fuel/prices', productController.updateFuelPrices);
router.get('/products/lookup', productController.lookupProduct);
router.get('/products/lookup/:code', productController.lookupProduct);
router.post('/products', validate(productSchema), productController.createProduct);
router.put('/products/:id', validate(productUpdateSchema), productController.updateProduct);
router.delete('/products/:id', productController.deleteProduct);

// SMTP Configuration
router.get('/smtp/:branchId', checkPermission(['manage_smtp', 'manage_settings', 'manage_branches', 'manage_companies']), smtpController.getSmtpByBranch);
router.post('/smtp', checkPermission(['manage_smtp', 'manage_settings', 'manage_branches', 'manage_companies']), smtpController.saveSmtp);
router.post('/smtp/test', checkPermission(['manage_smtp', 'manage_settings', 'manage_branches', 'manage_companies']), smtpController.testSmtp);

// System Settings
router.get('/settings', settingsController.getSettings);
router.put('/settings', checkPermission(['manage_system_settings', 'manage_settings', 'manage_companies']), settingsController.updateSettings);
router.get('/settings/update-policies', checkPermission(['manage_settings', 'manage_companies', 'manage_roles']), settingsController.getCompanyUpdatePolicies);
router.put('/settings/update-policies', checkPermission(['manage_settings', 'manage_companies', 'manage_roles']), settingsController.saveCompanyUpdatePolicies);

// Taxes Configuration
router.use('/taxes', taxRoutes);

// Physical Inventory
router.get('/inventory/physical/products', inventoryController.getProductsForPhysicalInventory);
router.get('/inventory/physical', inventoryController.getPhysicalInventories);
router.get('/inventory/physical/:id', inventoryController.getPhysicalInventoryDetail);
router.post('/inventory/physical/save', validate(inventoryPhysicalSchema), inventoryController.savePhysicalInventory);
router.post('/inventory/physical/:id/apply', inventoryController.applyPhysicalInventory);
router.delete('/inventory/physical/:id', inventoryController.deletePhysicalInventory);

// Physical Inventory - Scan Sessions (QR public access)
router.post('/inventory/physical/:id/scan-session', inventoryScanController.createScanSession);
router.get('/inventory/physical/:id/scans', inventoryScanController.getSessionScans);
router.post('/inventory/physical/:id/apply-scans', inventoryScanController.applyScans);
router.post('/inventory/physical/:id/reject-scans', inventoryScanController.rejectScans);
router.delete('/inventory/physical/scan-session/:id', inventoryScanController.deleteScanSession);

// Inventory
router.get('/inventory', inventoryController.getInventory);
router.get('/inventory/stock-report', inventoryController.getInventoryStockReport);
router.get('/inventory/movements-report', inventoryController.getInventoryMovementsReport);
router.get('/inventory/kardex', inventoryController.getKardex);
router.get('/inventory/kardex-report', inventoryController.getKardexReport);
router.get('/inventory/kardex/origin/:id', inventoryController.getKardexOriginDetail);
router.get('/inventory/valuation-report', inventoryController.getInventoryValuationReport);
router.get('/inventory/turnover-report', inventoryController.getInventoryTurnoverReport);
router.get('/inventory/transfers', inventoryController.getTransfers);
router.get('/inventory/transfers/reports/pdf', inventoryController.getTransfersReportPDF);
router.get('/inventory/transfers/:id', inventoryController.getTransferDetail);
router.post('/inventory/transfers', validate(inventoryTransferSchema), inventoryController.createTransfer);
router.delete('/inventory/transfers/:id', inventoryController.deleteTransfer);

// Inventory Adjustments
router.get('/inventory/motivos', inventoryAdjustmentController.getMotivos);
router.post('/inventory/motivos', validate(inventoryMotivoSchema), inventoryAdjustmentController.createMotivo);
router.put('/inventory/motivos/:id', validate(inventoryMotivoUpdateSchema), inventoryAdjustmentController.updateMotivo);
router.delete('/inventory/motivos/:id', inventoryAdjustmentController.deleteMotivo);
router.get('/inventory/adjustments', inventoryAdjustmentController.getAdjustments);
router.get('/inventory/adjustments/reports/pdf', inventoryAdjustmentController.getAdjustmentsReportPDF);
router.post('/inventory/adjustments', validate(inventoryAdjustmentSchema), inventoryAdjustmentController.createAdjustment);
router.get('/inventory/adjustments/:id', inventoryAdjustmentController.getAdjustmentById);
router.put('/inventory/adjustments/:id', validate(inventoryAdjustmentUpdateSchema), inventoryAdjustmentController.updateAdjustment);
router.post('/inventory/adjustments/:id/void', inventoryAdjustmentController.voidAdjustment);

// Purchases
router.get('/purchases', purchaseController.getPurchases);
router.post('/purchases', validate(purchaseCreateSchema), purchaseController.createPurchase);
router.post('/purchases/scan-dte', memoryUpload.single('file'), purchaseController.scanDteInvoice);
router.post('/purchases/scan-session', purchaseController.createScanSession);
router.get('/purchases/scan-session/:sessionId', purchaseController.getScanSessionStatus);
router.get('/purchases/reports/pdf', purchaseController.getPurchaseReportPDF);
router.get('/purchases/pdf/:id', purchaseController.exportPurchasePDF);

// Purchase Checks (Chq Contado) — MUST be before /purchases/:id to avoid route conflict
const purchaseCheckController = require('../controllers/purchaseCheck.controller');
router.get('/purchases/checks/reports/pdf', purchaseCheckController.getPurchaseCheckReportPDF);
router.get('/purchases/checks', purchaseCheckController.getChecks);
router.post('/purchases/checks', validate(purchaseCheckSchema), purchaseCheckController.createCheck);
router.get('/purchases/checks/verify-rrs-providers', purchaseCheckController.verifyProvidersInRrs);
router.get('/purchases/checks/:id', purchaseCheckController.getCheckById);
router.put('/purchases/checks/:id', validate(purchaseCheckUpdateSchema), purchaseCheckController.updateCheck);
router.delete('/purchases/checks/:id', purchaseCheckController.deleteCheck);
router.post('/purchases/checks/:id/deliver', purchaseCheckController.deliverCheck);
router.post('/purchases/checks/:id/request', purchaseCheckController.requestCheck);
router.post('/purchases/checks/:id/revert', purchaseCheckController.revertCheck);
router.get('/purchases/checks/config/:branchId', purchaseCheckController.getChqConfig);
router.post('/purchases/checks/config', validate(purchaseCheckConfigSchema), purchaseCheckController.saveChqConfig);
router.post('/purchases/checks/rrs-num-cheque', purchaseCheckController.getRrsNumCheque);
router.post('/purchases/checks/sync-providers', purchaseCheckController.syncProviders);

// Quedan
const quedanController = require('../controllers/quedan.controller');
router.get('/purchases/quedans/reports/pdf', quedanController.getQuedanReportPDF);
router.get('/purchases/quedans', quedanController.getQuedans);
router.post('/purchases/quedans', validate(quedanSchema), quedanController.createQuedan);
router.post('/purchases/quedans/rrs-num-cheque', quedanController.getRrsNumCheque);
router.get('/purchases/quedans/:id', quedanController.getQuedanById);
router.put('/purchases/quedans/:id', validate(quedanUpdateSchema), quedanController.updateQuedan);
router.delete('/purchases/quedans/:id', quedanController.deleteQuedan);
router.post('/purchases/quedans/:id/deliver', quedanController.deliverQuedan);
router.post('/purchases/quedans/:id/request', quedanController.requestQuedan);
router.post('/purchases/quedans/:id/revert', quedanController.revertQuedan);

router.get('/purchases/:id', purchaseController.getPurchaseById);
router.put('/purchases/:id', validate(purchaseUpdateSchema), purchaseController.updatePurchase);
router.post('/purchases/:id/void', purchaseController.voidPurchase);
router.post('/purchases/:id/emit-dte', purchaseController.emitPurchaseDTE);
router.get('/purchases/:id/dte-pdf', purchaseController.getPurchaseDtePdf);
router.get('/purchases/:id/dte-json', purchaseController.getPurchaseDteJson);

// Expenses
router.get('/expenses', expenseController.getExpenses);
router.get('/expenses/types', expenseController.getExpenseTypes);
router.get('/expenses/reports/pdf', expenseController.getExpenseReportPDF);
router.post('/expenses', validate(expenseCreateSchema), expenseController.createExpense);
router.post('/expenses/scan-dte', memoryUpload.single('file'), purchaseController.scanDteInvoice);
router.get('/expenses/:id', expenseController.getExpenseById);
router.put('/expenses/:id', validate(expenseUpdateSchema), expenseController.updateExpense);
router.post('/expenses/:id/void', expenseController.voidExpense);
router.post('/expenses/:id/emit-dte', expenseController.emitExpenseDTE);
router.get('/expenses/:id/dte-pdf', expenseController.getExpenseDtePdf);
router.get('/expenses/:id/dte-json', expenseController.getExpenseDteJson);
router.get('/documents/check-duplicate', documentValidator.checkDocumentDuplicate);

// Sales
router.get('/sales', salesController.getSales);
router.get('/sales/remisiones/pending', salesController.getPendingRemisiones);
router.get('/sales/check-cr', salesController.checkExistingCR);

router.get('/sales/reports/pdf', salesController.getSalesReportPDF);
router.get('/sales/reports/by-category', salesController.getSalesByCategory);
router.get('/sales/reports/category/pdf', salesController.exportSalesByCategoryPDF);
router.get('/sales/reports/daily', salesController.getDailySales);
router.get('/sales/reports/daily/pdf', salesController.exportDailySalesPDF);
router.get('/sales/reports/by-customer/pdf', salesController.exportSalesByCustomerPDF);
router.get('/sales/reports/pos', salesController.getSalesByPOS);
router.get('/sales/reports/pos/pdf', salesController.exportSalesByPOSPDF);
router.get('/sales/reports/tienda-shifts', checkPermission('view_sales_tienda_shift_report'), salesController.getStoreSalesByShift);
router.get('/sales/reports/tienda-shifts/pdf', checkPermission('view_sales_tienda_shift_report'), salesController.exportStoreSalesByShiftPDF);
router.get('/sales/reports/detalle/pdf', salesController.exportSalesDetailPDF);
router.get('/sales/reports/discounts', checkPermission('view_sales_discounts_report'), salesController.getSalesDiscountsData);
router.get('/sales/reports/discounts/pdf', checkPermission('view_sales_discounts_report'), salesController.exportSalesDiscountsReport);
router.get('/sales/reports/store-profitability', checkPermission('view_store_profitability_report'), storeProfitabilityController.getStoreProfitabilityData);
router.get('/sales/reports/store-profitability/pdf', checkPermission('view_store_profitability_report'), storeProfitabilityController.exportStoreProfitabilityPDF);
router.get('/sales/reports/top-products-by-category', checkPermission('view_sales_top_products_category_report'), topProductsReportController.getTopProductsByCategoryData);
router.get('/sales/reports/top-products-by-category/pdf', checkPermission('view_sales_top_products_category_report'), topProductsReportController.exportTopProductsByCategory);
router.post('/sales', validate(saleCreateSchema), salesController.createSale);
router.get('/sales/rtee/:id', salesController.exportRTEE);
router.post('/sales/resend-email/:id', salesController.resendDTEEmail);
router.get('/sales/dte-json/:id', salesController.getDTEJson);

// Sales Settings (Configuración Tienda) — antes de /sales/:id
router.get('/sales/settings', salesConfigController.getSettings);
router.put('/sales/settings', validate(salesSettingsSchema), salesConfigController.updateSettings);

// Comida a la Vista (Menú rápido visual en POS + Administración en Ventas)
router.get('/comida-vista/menu', comidaVistaController.getPosMenu);
router.get('/comida-vista/admin', checkPermission('manage_comida_vista'), comidaVistaController.getAdminData);
router.post('/comida-vista/sections', checkPermission('manage_comida_vista'), comidaVistaController.createSection);
router.put('/comida-vista/sections/:id', checkPermission('manage_comida_vista'), comidaVistaController.updateSection);
router.delete('/comida-vista/sections/:id', checkPermission('manage_comida_vista'), comidaVistaController.deleteSection);
router.post('/comida-vista/items', checkPermission('manage_comida_vista'), comidaVistaController.addItems);
router.post('/comida-vista/items/import-category', checkPermission('manage_comida_vista'), comidaVistaController.importCategoryItems);
router.put('/comida-vista/items/reorder', checkPermission('manage_comida_vista'), comidaVistaController.reorderItems);
router.put('/comida-vista/items/:id', checkPermission('manage_comida_vista'), comidaVistaController.updateItem);
router.delete('/comida-vista/items/:id', checkPermission('manage_comida_vista'), comidaVistaController.deleteItem);

// Sales - Remesa Deliveries (Entrega de Remesas - Ventas/Tienda) — antes de /sales/:id
router.get('/sales/remesas/pending', salesRemesaDeliveryController.getPendingRemesas);
router.get('/sales/remesa-deliveries', salesRemesaDeliveryController.getDeliveries);
router.post('/sales/remesa-deliveries', validate(salesRemesaDeliverySchema), salesRemesaDeliveryController.createDelivery);
router.put('/sales/remesa-deliveries/:id', validate(salesRemesaDeliveryUpdateSchema), salesRemesaDeliveryController.updateDelivery);
router.get('/sales/remesa-deliveries/:id', salesRemesaDeliveryController.getDelivery);
router.put('/sales/remesa-deliveries/:id/entregar', salesRemesaDeliveryController.entregarDelivery);
router.put('/sales/remesa-deliveries/:id/revertir-entregado', salesRemesaDeliveryController.revertirEntregado);
router.post('/sales/remesa-deliveries/:id/send-to-rrs', salesRemesaDeliveryController.resendToRrs);
router.get('/sales/remesa-deliveries/:id/pdf', salesRemesaDeliveryController.getDeliveryPdf);
router.delete('/sales/remesa-deliveries/:id', salesRemesaDeliveryController.deleteDelivery);

// Sales - Ventas Tienda por fecha (Envío a RRS) — antes de /sales/:id
router.get('/sales/tienda/ventas', checkPermission('send_sales_rrs'), tiendaVentasController.getVentasByDate);
router.post('/sales/tienda/ventas/rrs', checkPermission('send_sales_rrs'), validate(salesTiendaRrsSchema), tiendaVentasController.sendVentasToRrs);
router.post('/sales/tienda/sync-auto', checkPermission('send_sales_rrs'), tiendaVentasController.syncAutoNow);

router.put('/sales/change-shift', checkPermission('manage_dte_shift_change'), validate(saleChangeShiftSchema), salesController.changeSalesShift);

// DTE Statistics
router.get('/sales/dte-stats', salesController.getDteStats);

// Sales Integrity Audit (Auditoría Forense y Duplicidad de Ventas)
router.get('/sales/audit-integrity', salesController.getSalesIntegrityAudit);
router.get('/sales/audit-integrity/pdf', salesController.exportSalesIntegrityAuditPDF);
router.post('/sales/audit-integrity/sync-stamps', salesController.syncUnsyncedDteStamps);

// Corrección y regeneración masiva de DTE rechazados/pendientes (antes de /sales/:id)
router.get('/sales/dte-correction/search-docs', salesController.searchRelatedDteDocuments);
router.get('/sales/batch-regenerate/candidates', checkPermission('regenerate_dte'), salesController.getBatchRegenerateCandidates);
router.post('/sales/batch-regenerate-dte', checkPermission('regenerate_dte'), salesController.batchRegenerateRejectedDTE);

router.get('/sales/:id', salesController.getSaleById);
router.get('/sales/:id/dte-diagnosis', salesController.getDteDiagnosis);
router.get('/sales/:id/dte-correction-context', salesController.getDteCorrectionContext);
router.post('/sales/:id/dte-correction/recalculate', validate(dteRecalculatePreviewSchema), salesController.previewDteRecalculation);
router.put('/sales/:id/dte-correction', validate(dteCorrectionSchema), salesController.applyDteCorrection);
router.post('/sales/:id/void', salesController.voidSale);
router.post('/sales/:id/retransmit', salesController.retransmitSaleDTE);
router.get('/sales/:id/regenerate-preview', checkPermission('regenerate_dte'), salesController.getRegenerateDTEPreview);
router.post('/sales/:id/regenerate-dte', checkPermission('regenerate_dte'), salesController.regenerateDTE);
router.put('/sales/:id/edit-dte-items', validate(editDTEItemsSchema), salesController.editDTEItems);
router.put('/sales/:id/customer', validate(saleCustomerUpdateSchema), salesController.updateSaleCustomer);

// Contingency (proxy to dte-api)
router.get('/contingency/status', salesController.getContingencyStatus);
router.post('/contingency/start', salesController.startContingency);
router.post('/contingency/stop/:id', salesController.stopContingency);
router.post('/contingency/simulate-outage', salesController.simulateOutage);
router.post('/contingency/trigger-autoclose', salesController.triggerAutoClose);

// Retorno / ERET (proxy to dte-api)
router.get('/retorno', salesController.listRetornos);
router.get('/retorno/search-dtes', salesController.searchRetornoEligibleDtes);
router.post('/retorno/emit', salesController.emitRetorno);
router.get('/retorno/status/:codigoGeneracion', salesController.getRetornoStatus);

// DTE lookup by codigo generacion (for ERET and general use)
router.get('/dte/:codigoGeneracion', salesController.getDTEByCodigoGeneracion);

// POS Shifts (Corte de Caja)
router.get('/shifts', checkPermission(['view_shifts_history', 'process_shifts_arqueo']), shiftController.getShiftsHistory);
router.get('/shifts/reports/arqueos/pdf', checkPermission(['view_shifts_history', 'process_shifts_arqueo']), shiftController.exportArqueosPDF);
router.get('/shifts/current', shiftController.getCurrentShift);
router.post('/shifts/open', checkPermission('manage_cash_open_close'), validate(shiftOpenSchema), shiftController.openShift);
router.get('/shifts/:id/summary', checkPermission(['manage_cash_open_close', 'view_shifts_history', 'process_shifts_arqueo']), shiftController.getShiftSummary);
router.post('/shifts/:id/arqueo', checkPermission('process_shifts_arqueo'), validate(shiftArqueoSchema), shiftController.saveArqueo);
router.post('/shifts/:id/close', checkPermission('manage_cash_open_close'), validate(shiftArqueoSchema), shiftController.closeShift);
router.get('/shifts/:id/sellers', shiftController.getShiftSellers);
router.put('/shifts/:id/sellers', checkPermission(['manage_cash_open_close', 'manage_shifts_edit']), validate(shiftSellersUpdateSchema), shiftController.updateShiftSellers);
router.put('/shifts/:id', checkPermission('manage_shifts_edit'), validate(shiftUpdateSchema), shiftController.updateShift);
router.delete('/shifts/:id', checkPermission('manage_shifts_edit'), shiftController.deleteShift);

// Dashboard
router.get('/dashboard/general-stats', dashboardController.getStats);
router.get('/dashboard/category-sales', dashboardController.getCategorySales);
router.get('/dashboard/pista-stats', dashboardController.getPistaStats);
router.get('/dashboard/tienda-stats', dashboardController.getTiendaStats);
router.get('/dashboard/andelsa-stats', dashboardController.getAndelsaStats);
router.get('/dashboard/server-stats', dashboardController.getServerStats);

// Product Combos
router.get('/combos', comboController.getCombos);
router.post('/combos', validate(comboSchema), comboController.createCombo);
router.put('/combos/:id', validate(comboUpdateSchema), comboController.updateCombo);
router.delete('/combos/:id', comboController.deleteCombo);

// Customer Specific Discounts
router.get('/customer-discounts', customerDiscountController.getDiscounts);
router.post('/customer-discounts', validate(customerDiscountSchema), customerDiscountController.createDiscount);
router.put('/customer-discounts/:id', validate(customerDiscountSchema), customerDiscountController.updateDiscount);
router.delete('/customer-discounts/:id', customerDiscountController.deleteDiscount);

// Product Discount Rules
router.get('/discount-rules', discountRulesController.getRules);
router.post('/discount-rules', validate(discountRuleSchema), discountRulesController.createRule);
router.put('/discount-rules/:id', validate(discountRuleUpdateSchema), discountRulesController.updateRule);
router.delete('/discount-rules/:id', discountRulesController.deleteRule);

// Sales Promotions
router.get('/promotions', promotionController.getPromotions);
router.get('/promotions/active-pos', promotionController.getActivePromotionsForPos);
router.get('/promotions/:id', promotionController.getPromotionById);
router.post('/promotions', validate(promotionSchema), promotionController.createPromotion);
router.put('/promotions/:id', validate(promotionUpdateSchema), promotionController.updatePromotion);
router.delete('/promotions/:id', promotionController.deletePromotion);

// Accounts Receivable (CXC)
router.get('/cxc/statement', cxcController.getCustomerStatement);
router.get('/cxc/statement/pdf', cxcController.exportStatementPDF);
router.post('/cxc/statement/send-email', cxcController.sendStatementEmail);
router.get('/cxc/aging-report', cxcController.getAgingReport);
router.get('/cxc/aging-report/pdf', cxcController.exportAgingPDF);
router.get('/cxc/reports/pending-detailed/pdf', cxcController.exportPendingDocumentsDetailedPDF);
router.get('/cxc/reports/detailed-statement/pdf', cxcController.exportDetailedStatementPDF);
router.post('/cxc/aging-report/send-email', cxcController.sendAgingEmail);
router.get('/cxc/pending-documents', cxcController.getPendingDocuments);
router.get('/cxc/payments', cxcController.getPaymentHistory);
router.get('/cxc/payments/:id', cxcController.getPaymentById);
router.post('/cxc/payments', validate(cxcPaymentSchema), cxcController.registerPayment);
router.put('/cxc/payments/:id', validate(cxcPaymentUpdateSchema), cxcController.updatePayment);
router.delete('/cxc/payments/:id', cxcController.deletePayment);
router.post('/cxc/payments/:id/send-email', cxcController.sendReceiptEmail);
router.get('/cxc/payments/:id/pdf', cxcController.exportPaymentPDF);
router.get('/cxc/balances-report', cxcController.getCustomerBalancesReport);
router.get('/cxc/anticipos/statement', cxcController.getAnticiposStatement);
router.get('/cxc/anticipos/statement/pdf', cxcController.exportAnticiposStatementPDF);
router.post('/cxc/anticipos/statement/send-email', cxcController.sendAnticiposStatementEmail);

router.get('/cxc/trupput/statement', cxcController.getTrupputStatement);
router.get('/cxc/trupput/statement/pdf', cxcController.exportTrupputStatementPDF);
router.post('/cxc/trupput/statement/send-email', cxcController.sendTrupputStatementEmail);
router.post('/cxc/reconcile-gas-creditos', gasCloseoutController.reconcileGasCreditos);

// Accounts Payable (CXP)
const cxpController = require('../controllers/cxp.controller');
router.get('/cxp/statement', cxpController.getProviderStatement);
router.get('/cxp/statement/pdf', cxpController.exportProviderStatementPDF);
router.post('/cxp/statement/send-email', cxpController.sendProviderStatementEmail);
router.get('/cxp/aging-report', cxpController.getProviderAgingReport);
router.get('/cxp/aging-report/pdf', cxpController.exportProviderAgingPDF);
router.post('/cxp/aging-report/send-email', cxpController.sendProviderAgingEmail);
router.get('/cxp/pending-documents', cxpController.getPendingDocuments);
router.get('/cxp/reports/pending-detailed/pdf', cxpController.exportProviderPendingDocumentsDetailedPDF);
router.get('/cxp/payments', cxpController.getPaymentHistory);
router.get('/cxp/payments/:id', cxpController.getPaymentById);
router.post('/cxp/payments', validate(cxpPaymentSchema), cxpController.registerPayment);
router.put('/cxp/payments/:id', validate(cxpPaymentUpdateSchema), cxpController.updatePayment);
router.delete('/cxp/payments/:id', cxpController.deletePayment);
router.post('/cxp/payments/:id/send-email', cxpController.sendReceiptEmail);
router.get('/cxp/balances-report', cxpController.getProviderBalancesReport);
router.get('/cxp/payments/:id/pdf', cxpController.exportPaymentPDF);

// Libros de IVA
router.get('/vat-books/purchases-pdf', vatBooksController.getVatBookPurchasesPDF);
router.get('/vat-books/sales-taxpayers-pdf', vatBooksController.getVatBookSalesTaxpayersPDF);
router.get('/vat-books/sales-consumers-pdf', vatBooksController.getVatBookSalesConsumersPDF);
router.get('/vat-books/anexos-iva', vatBooksController.getVatBookAnexosIVA);
router.get('/vat-books/anexos-iva-pdf', vatBooksController.getVatBookAnexosIVAPDF);
router.get('/vat-books/anexos-iva-excel', vatBooksController.getVatBookAnexosIVAExcel);
router.get('/vat-books/liquidation', checkPermission('view_vat_liquidation'), vatBooksController.getVatLiquidationData);
router.get('/vat-books/liquidation/pdf', checkPermission('view_vat_liquidation'), vatBooksController.getVatLiquidationPDF);
router.get('/vat-books/liquidation/excel', checkPermission('view_vat_liquidation'), vatBooksController.getVatLiquidationExcel);
router.get('/vat-books/liquidation/anexos-hacienda/summary', checkPermission('view_vat_liquidation'), vatHaciendaAnexosController.getAnexosSummary);
router.get('/vat-books/liquidation/anexos-hacienda/contribuyentes', checkPermission('view_vat_liquidation'), vatHaciendaAnexosController.downloadTaxpayersAnnexCsv);
router.get('/vat-books/liquidation/anexos-hacienda/compras', checkPermission('view_vat_liquidation'), vatHaciendaAnexosController.downloadPurchasesAnnexCsv);
router.get('/vat-books/liquidation/anexos-hacienda/:type', checkPermission('view_vat_liquidation'), vatHaciendaAnexosController.downloadAnnexCsvByType);

// VAT Declarations (Anexos F-07)
router.get('/vat-books/declarations/anticipo-cuenta', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getAnticipoCuenta);
router.get('/vat-books/declarations/anticipo-cuenta/pdf', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getAnticipoCuentaPdf);
router.get('/vat-books/declarations/anticipo-cuenta/excel', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getAnticipoCuentaExcel);

router.get('/vat-books/declarations/retenciones-emitidas', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getRetencionesEmitidas);
router.get('/vat-books/declarations/retenciones-emitidas/pdf', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getRetencionesEmitidasPdf);
router.get('/vat-books/declarations/retenciones-emitidas/excel', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getRetencionesEmitidasExcel);

router.get('/vat-books/declarations/retenciones-recibidas', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getRetencionesRecibidas);
router.get('/vat-books/declarations/retenciones-recibidas/pdf', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getRetencionesRecibidasPdf);
router.get('/vat-books/declarations/retenciones-recibidas/excel', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getRetencionesRecibidasExcel);

router.get('/vat-books/declarations/percepciones', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getPercepciones);
router.get('/vat-books/declarations/percepciones/pdf', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getPercepcionesPdf);
router.get('/vat-books/declarations/percepciones/excel', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getPercepcionesExcel);

router.get('/vat-books/declarations/compras', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getCompras);
router.get('/vat-books/declarations/compras/pdf', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getComprasPdf);
router.get('/vat-books/declarations/compras/excel', checkPermission('view_iva_declaraciones'), vatDeclarationsController.getComprasExcel);

// Accounting Module
router.get('/accounting/account-types', accountingController.getAccountTypes);
router.post('/accounting/account-types', validate(accountTypeSchema), accountingController.createAccountType);
router.put('/accounting/account-types/:id', validate(accountTypeUpdateSchema), accountingController.updateAccountType);
router.delete('/accounting/account-types/:id', accountingController.deleteAccountType);

router.get('/accounting/entry-types', accountingController.getEntryTypes);
router.post('/accounting/entry-types', validate(entryTypeSchema), accountingController.createEntryType);
router.put('/accounting/entry-types/:id', validate(entryTypeUpdateSchema), accountingController.updateEntryType);
router.delete('/accounting/entry-types/:id', accountingController.deleteEntryType);

router.get('/accounting/accounts', accountingController.getAccounts);
router.post('/accounting/accounts', validate(accountSchema), accountingController.createAccount);
router.put('/accounting/accounts/:id', validate(accountUpdateSchema), accountingController.updateAccount);
router.delete('/accounting/accounts/:id', accountingController.deleteAccount);

router.get('/accounting/entries', accountingController.getEntries);
router.get('/accounting/entries/:id', accountingController.getEntry);
router.post('/accounting/entries', validate(entrySchema), accountingController.createEntry);
router.put('/accounting/entries/:id', validate(entryUpdateSchema), accountingController.updateEntry);
router.put('/accounting/entries/:id/void', accountingController.voidEntry);
router.get('/accounting/entries/:id/print', accountingReportsController.getImpresionPartidas);
router.get('/accounting/trial-balance', accountingController.getTrialBalance);
router.post('/accounting/closing', accountingController.performClosing);
router.post('/accounting/opening', accountingController.performOpening);
router.get('/accounting/settings', accountingController.getSettings);
router.post('/accounting/settings', accountingController.saveSettings);
router.post('/accounting/import/validate', accountingController.validateAccounts);
router.post('/accounting/import', accountingController.importAccounts);

// Accounting Generation (partidas automaticas de ventas/compras)
router.get('/accounting/generation/config', accountingGenerationController.getConfig);
router.post('/accounting/generation/preview', accountingGenerationController.preview);
router.post('/accounting/generation/generate', accountingGenerationController.generate);
router.get('/accounting/generation/entity-accounts', accountingGenerationController.listEntityAccounts);
router.post('/accounting/generation/entity-accounts', accountingGenerationController.saveEntityAccounts);

// Accounting Closeouts Generation (partidas automaticas de cierres de turno)
router.post('/accounting/generation/closeouts/preview', checkPermission('manage_accounting_contabilizar_turnos'), accountingCloseoutsController.preview);
router.post('/accounting/generation/closeouts/save-costs', checkPermission('manage_accounting_contabilizar_turnos'), accountingCloseoutsController.saveCosts);
router.post('/accounting/generation/closeouts/generate', checkPermission('manage_accounting_contabilizar_turnos'), accountingCloseoutsController.generate);
router.get('/accounting/generation/closeouts/costs-report', checkPermission('manage_accounting_contabilizar_turnos'), accountingCloseoutsController.costsReport);

// Accounting Bank & Checks Generation (partidas de cheques y movimientos bancarios)
router.get('/accounting/generation/bank/cheques', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.getCheques);
router.get('/accounting/generation/bank/movements', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.getMovements);
router.post('/accounting/generation/bank/preview-entry', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.previewEntry);
router.post('/accounting/generation/bank/generate-entry', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.generateEntry);
router.post('/accounting/generation/bank/generate-batch', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.generateBatch);
router.get('/accounting/generation/bank/reservation/movements', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.getReservation);
router.post('/accounting/generation/bank/reservation/save', checkPermission('manage_accounting_contabilizar_bancos'), accountingBankController.saveReservation);

// Accounting Correlativos (numeracion de partidas)
router.get('/accounting/correlativos', accountingCorrelativosController.getCorrelativos);
router.post('/accounting/correlativos', validate(accountingCorrelativosSchema), accountingCorrelativosController.saveCorrelativos);
router.post('/accounting/correlativos/renumber', validate(accountingRenumberSchema), accountingCorrelativosController.renumber);

// Office DB Connection
router.get('/accounting/office/connection', checkPermission(['manage_accounting_office_connection', 'manage_accounting_settings', 'manage_accounting']), officeConnectionController.getConnection);
router.post('/accounting/office/connection', checkPermission(['manage_accounting_office_connection', 'manage_accounting_settings', 'manage_accounting']), officeConnectionController.saveConnection);
router.post('/accounting/office/test', checkPermission(['manage_accounting_office_connection', 'manage_accounting_settings', 'manage_accounting']), officeConnectionController.test);

// Accounting Reports
router.get('/accounting/reports/libro-diario', accountingReportsController.getLibroDiario);
router.get('/accounting/reports/libro-diario-mayor', accountingReportsController.getLibroDiarioMayor);
router.get('/accounting/reports/libro-mayor', accountingReportsController.getLibroMayor);
router.get('/accounting/reports/estado-resultados', accountingReportsController.getEstadoResultados);
router.get('/accounting/reports/balance-general', accountingReportsController.getBalanceGeneral);
router.get('/accounting/reports/anexo-balance', accountingReportsController.getAnexoBalance);
router.get('/accounting/reports/auxiliar-operaciones', accountingReportsController.getAuxiliarOperaciones);
router.get('/accounting/reports/balance-comprobacion', accountingReportsController.getBalanceComprobacion);
router.get('/accounting/reports/listado-partidas', accountingReportsController.getListadoPartidas);
router.get('/accounting/reports/cambios-patrimonio', accountingReportsController.getCambiosPatrimonio);
router.get('/accounting/reports/flujo-efectivo', accountingReportsController.getFlujoEfectivo);
router.get('/accounting/reports/balance-comparativo', accountingReportsController.getBalanceComparativo);
router.get('/accounting/reports/cedula-auditoria', accountingReportsController.getCedulaAuditoria);
router.get('/accounting/reports/retenciones', accountingReportsController.getRetenciones);
router.get('/accounting/reports/impresion-partidas', accountingReportsController.getImpresionPartidas);

// Accounting Audit & Quality Control (Auditoría Contable Integral)
router.get('/accounting/audit/overview', checkPermission('manage_accounting_audit'), accountingAuditController.getAuditOverview);
router.get('/accounting/audit/catalog', checkPermission('manage_accounting_audit'), accountingAuditController.auditCatalog);
router.get('/accounting/audit/entries', checkPermission('manage_accounting_audit'), accountingAuditController.auditEntries);
router.get('/accounting/audit/entries/:id', checkPermission('manage_accounting_audit'), accountingAuditController.getEntryDetail);
router.post('/accounting/audit/ai-diagnosis', checkPermission('manage_accounting_audit'), accountingAuditController.runAIDiagnosis);
router.post('/accounting/audit/quick-fix', checkPermission('manage_accounting_audit'), accountingAuditController.quickFixAccount);
router.post('/accounting/audit/quick-fix-entry', checkPermission('manage_accounting_audit'), accountingAuditController.quickFixEntry);
router.get('/accounting/audit/export-excel', checkPermission('manage_accounting_audit'), accountingAuditController.exportAuditExcel);

// AI Assistant
router.use('/ai', aiRoutes);

// Industrial Egg Processing Module
const eggIndustrialRoutes = require('./eggIndustrial.routes');
router.use('/egg-industrial', eggIndustrialRoutes);

// CRM — Acuerdos Comerciales de Precios con Clientes y Configuración
router.get('/crm/customer-agreements', crmAgreementsController.getAgreements);
router.get('/crm/customer-agreements/active-by-customer/:customerId', crmAgreementsController.getActiveAgreementsByCustomer);
router.post('/crm/customer-agreements', validate(agreementSchema), crmAgreementsController.saveAgreement);
router.delete('/crm/customer-agreements/:id', crmAgreementsController.deleteAgreement);
router.get('/crm/settings', crmAgreementsController.getCrmSettings);
router.post('/crm/settings', validate(crmSettingsSchema), crmAgreementsController.updateCrmSettings);

// CRM — Cotizador Comercial y Firmas Digitales
router.get('/crm/quotations', crmQuotationController.getQuotations);
router.get('/crm/quotations/:id', crmQuotationController.getQuotationById);
router.post('/crm/quotations', validate(quotationCreateSchema), crmQuotationController.createQuotation);
router.put('/crm/quotations/:id', validate(quotationUpdateSchema), crmQuotationController.updateQuotation);
router.delete('/crm/quotations/:id', crmQuotationController.deleteQuotation);
router.patch('/crm/quotations/:id/status', validate(quotationStatusSchema), crmQuotationController.updateStatus);
router.post('/crm/quotations/:id/convert-to-agreement', crmQuotationController.convertToAgreement);
router.post('/crm/quotations/:id/duplicate', crmQuotationController.duplicateQuotation);
router.get('/crm/quotations/:id/pdf', crmQuotationController.getQuotationPdf);
router.get('/crm/quotations/:id/docx', crmQuotationController.getQuotationDocx);
router.post('/crm/quotations/:id/send-email', validate(quotationEmailSchema), crmQuotationController.sendQuotationEmail);
router.post('/crm/user-signature', validate(userSignatureSchema), crmQuotationController.saveUserSignature);
router.get('/crm/user-signature', crmQuotationController.getUserSignature);



// Gas Station - Distributors
router.get('/gas-station/distributors', gasDistributorController.getDistributors);
router.post('/gas-station/distributors', validate(gasDistributorSchema), gasDistributorController.createDistributor);
router.put('/gas-station/distributors/:id', validate(gasDistributorUpdateSchema), gasDistributorController.updateDistributor);
router.delete('/gas-station/distributors/:id', gasDistributorController.deleteDistributor);

// Gas Station - Islands
router.get('/gas-station/islands', islandController.getIslands);
router.post('/gas-station/islands', validate(gasIslandSchema), islandController.createIsland);
router.put('/gas-station/islands/:id', validate(gasIslandUpdateSchema), islandController.updateIsland);
router.delete('/gas-station/islands/:id', islandController.deleteIsland);

// Gas Station - Nozzles
router.get('/gas-station/nozzles', nozzleController.getNozzles);
router.post('/gas-station/nozzles', validate(gasNozzleSchema), nozzleController.createNozzle);
router.put('/gas-station/nozzles/:id', validate(gasNozzleUpdateSchema), nozzleController.updateNozzle);
router.delete('/gas-station/nozzles/:id', nozzleController.deleteNozzle);

// Gas Station - Tanks
router.get('/gas-station/tanks', tankController.getTanks);
router.post('/gas-station/tanks', checkPermission('manage_gas_tanks'), validate(gasTankSchema), tankController.createTank);
router.put('/gas-station/tanks/:id', checkPermission('manage_gas_tanks'), validate(gasTankUpdateSchema), tankController.updateTank);
router.delete('/gas-station/tanks/:id', checkPermission('manage_gas_tanks'), tankController.deleteTank);

// Gas Station - Closeouts (Cierre de Lecturas)
router.post('/gas-station/closeouts/init', validate(initCloseoutSchema), gasCloseoutController.initCloseout);
router.post('/gas-station/closeouts/:id/tank-readings/init', gasCloseoutController.initTankReadings);
router.get('/gas-station/closeouts/next-turno', gasCloseoutController.getNextTurno);
router.get('/gas-station/closeouts/last-turno', gasCloseoutController.getLastTurno);
router.get('/gas-station/closeouts/print-day', gasCloseoutController.getAccumulatedDayPrintData);
router.get('/gas-station/closeouts', gasCloseoutController.getCloseouts);
router.get('/gas-station/closeouts/:id', gasCloseoutController.getCloseout);
router.get('/gas-station/closeouts/:id/changes', gasCloseoutController.getCloseoutChanges);
router.patch('/gas-station/closeouts/:closeoutId/readings/batch', validate(batchReadingsSchema), gasCloseoutController.batchUpdateReadings);
router.patch('/gas-station/closeouts/:closeoutId/readings/:id', validate(singleReadingUpdateSchema), gasCloseoutController.updateReading);
router.post('/gas-station/closeouts/:id/sync-fuel-prices', gasCloseoutController.syncCloseoutFuelPrices);
router.get('/gas-station/closeouts/:id/price-sync-preview', gasCloseoutController.getPriceSyncPreview);
router.post('/gas-station/closeouts/:id/request-price-sync', gasCloseoutController.requestPriceSync);
router.get('/gas-station/closeouts/:id/price-sync-status', gasCloseoutController.getPriceSyncStatus);
router.patch('/gas-station/closeouts/:closeoutId/tank-readings/batch', validate(batchTankReadingsSchema), gasCloseoutController.batchUpdateTankReadings);
router.patch('/gas-station/closeouts/:closeoutId/tank-readings/:id', validate(singleTankReadingUpdateSchema), gasCloseoutController.updateTankReading);
router.post('/gas-station/closeouts/:id/close', gasCloseoutController.closeCloseout);
router.post('/gas-station/closeouts/:id/reopen', checkPermission('manage_gas_closeout_reopen'), gasCloseoutController.reopenCloseout);
router.post('/gas-station/closeouts/:id/request-reopen', gasCloseoutController.requestReopen);
router.get('/gas-station/closeouts/:id/reopen-status', gasCloseoutController.getReopenStatus);
router.patch('/gas-station/closeouts/:id/fecha-turno', validate(closeoutFechaTurnoSchema), gasCloseoutController.updateCloseoutFechaTurno);
router.delete('/gas-station/closeouts/:id', gasCloseoutController.deleteCloseout);
router.put('/gas-station/closeouts/:id/despachadores', gasCloseoutController.updateCloseoutDespachadores);
router.put('/gas-station/closeouts/:id/despachador-nozzles', gasCloseoutController.updateCloseoutDespachadorNozzles);

// Gas Station - Wayne Fusion FFC Controller Integration
const fusionSettingsPerms = ['manage_fusion_settings', 'manage_gas_settings', 'manage_gas_readings_closure', 'view_gas_readings_history', 'manage_gas_closeouts', 'manage_settings', 'manage_companies'];
router.get('/gas-station/fusion/periods', gasFusionController.getPeriods);
router.get('/gas-station/fusion/periods/:periodId/readings', gasFusionController.getPeriodReadings);
router.get('/gas-station/fusion/test-connection', gasFusionController.testConnection);
router.post('/gas-station/fusion/test-connection', gasFusionController.testConnection);
router.get('/gas-station/fusion/configs', checkPermission(fusionSettingsPerms), gasFusionController.getStationConfigs);
router.put('/gas-station/fusion/configs', checkPermission(fusionSettingsPerms), gasFusionController.saveStationConfig);
router.get('/gas-station/fusion/agent-status', gasFusionController.getAgentStatus);
router.get('/gas-station/fusion/agent-config', checkPermission(fusionSettingsPerms), gasFusionController.getAgentConfig);
router.get('/gas-station/fusion/agent-launcher', checkPermission(fusionSettingsPerms), gasFusionController.getAgentLauncher);
router.get('/gas-station/fusion/agent-script', checkPermission(fusionSettingsPerms), gasFusionController.getAgentScript);
router.post('/gas-station/fusion/agent-sync', checkPermission(fusionSettingsPerms), gasFusionController.syncAgentConfig);
const fusionMonitorPerms = ['view_gas_fusion_monitor', 'manage_fusion_settings', 'manage_gas_readings_closure', 'view_gas_readings_history', 'manage_gas_closeouts', 'manage_gas_settings'];
router.get('/gas-station/fusion/transactions', checkPermission(fusionMonitorPerms), gasFusionController.getTransactions);
router.get('/gas-station/fusion/transactions/export', checkPermission(fusionMonitorPerms), gasFusionController.exportTransactions);
router.get('/gas-station/fusion/forecourt-snapshot', checkPermission(fusionMonitorPerms), gasFusionController.getForecourtSnapshot);

// Gas Station - Expense Categories
router.get('/gas-station/expense-categories', gasCloseoutController.getExpenseCategories);
router.post('/gas-station/expense-categories', validate(gasExpenseCategorySchema), gasCloseoutController.createExpenseCategory);
router.put('/gas-station/expense-categories/:id', validate(gasExpenseCategoryUpdateSchema), gasCloseoutController.updateExpenseCategory);
router.delete('/gas-station/expense-categories/:id', gasCloseoutController.deleteExpenseCategory);

// Gas Station - Closeout Expenses
router.get('/gas-station/closeouts/:id/expenses', gasCloseoutController.getExpenses);
router.post('/gas-station/closeouts/:id/expenses', validate(closeoutExpensesSchema), gasCloseoutController.saveExpenses);
router.delete('/gas-station/closeouts/:id/expenses/:expenseId', gasCloseoutController.deleteExpense);

// Gas Station - Closeout Remesas
router.get('/gas-station/closeouts/:id/remesas', gasCloseoutController.getRemesas);
router.post('/gas-station/closeouts/:id/remesas', validate(closeoutRemesasSchema), gasCloseoutController.saveRemesas);
router.delete('/gas-station/closeouts/:id/remesas/:remesaId', gasCloseoutController.deleteRemesa);

// Gas Station - Closeout Cupones
router.get('/gas-station/closeouts/:id/cupones', gasCloseoutController.getCupones);
router.post('/gas-station/closeouts/:id/cupones', validate(closeoutCuponesSchema), gasCloseoutController.saveCupones);
router.delete('/gas-station/closeouts/:id/cupones/:cuponId', gasCloseoutController.deleteCupon);

// Gas Station - Closeout Descuentos
router.get('/gas-station/closeouts/:id/descuentos', gasCloseoutController.getDescuentos);
router.post('/gas-station/closeouts/:id/descuentos', validate(closeoutDescuentosSchema), gasCloseoutController.saveDescuentos);
router.delete('/gas-station/closeouts/:id/descuentos/:descuentoId', gasCloseoutController.deleteDescuento);

// Gas Station - Closeout Adelantos
router.get('/gas-station/closeouts/:id/adelantos', gasCloseoutController.getAdelantos);
router.post('/gas-station/closeouts/:id/adelantos', validate(closeoutAdelantosSchema), gasCloseoutController.saveAdelantos);
router.delete('/gas-station/closeouts/:id/adelantos/:adelantoId', gasCloseoutController.deleteAdelanto);

// Gas Station - Settings
router.get('/gas-station/settings', gasConfigController.getSettings);
router.put('/gas-station/settings', validate(gasSettingsSchema), gasConfigController.updateSettings);

// Gas Station - Lubricant Products
router.get('/products/lubricants', productController.getLubricantProducts);

// Gas Station - Closeout Lubricant Readings
router.get('/gas-station/closeouts/:id/lubricantes', gasCloseoutController.getLubricantReadings);
router.post('/gas-station/closeouts/:id/lubricantes', validate(closeoutLubricantesSchema), gasCloseoutController.saveLubricantReadings);

// Gas Station - Despachadores
router.get('/gas-station/despachadores', gasDespachadorController.getDespachadores);
router.post('/gas-station/despachadores', validate(gasDespachadorSchema), gasDespachadorController.createDespachador);
router.put('/gas-station/despachadores/:id', validate(gasDespachadorUpdateSchema), gasDespachadorController.updateDespachador);
router.delete('/gas-station/despachadores/:id', gasDespachadorController.deleteDespachador);

// Gas Station - Despachador Nozzle Assignments
router.get('/gas-station/despachadores/:id/nozzles', gasDespachadorController.getDespachadorNozzles);
router.put('/gas-station/despachadores/:id/nozzles', validate(gasDespachadorNozzlesSchema), gasDespachadorController.updateDespachadorNozzles);
router.get('/gas-station/despachador-nozzles/all', gasDespachadorController.getAllAssignments);

// Gas Station - POS Types
router.get('/gas-station/pos-types', gasPosTypeController.getPosTypes);
router.post('/gas-station/pos-types', validate(gasPosTypeSchema), gasPosTypeController.createPosType);
router.put('/gas-station/pos-types/:id', validate(gasPosTypeUpdateSchema), gasPosTypeController.updatePosType);
router.delete('/gas-station/pos-types/:id', gasPosTypeController.deletePosType);

// Gas Station - Closeout Tarjetas
router.get('/gas-station/closeouts/:id/tarjetas', gasCloseoutController.getTarjetas);
router.post('/gas-station/closeouts/:id/tarjetas', validate(closeoutTarjetasSchema), gasCloseoutController.saveTarjetas);
router.delete('/gas-station/closeouts/:id/tarjetas/:tarjetaId', gasCloseoutController.deleteTarjeta);

// Gas Station - Closeout Cheques
router.get('/gas-station/closeouts/:id/cheques', gasCloseoutController.getCheques);
router.post('/gas-station/closeouts/:id/cheques', validate(closeoutChequesSchema), gasCloseoutController.saveCheques);
router.delete('/gas-station/closeouts/:id/cheques/:chequeId', gasCloseoutController.deleteCheque);

// Gas Station - Closeout Creditos
router.get('/gas-station/closeouts/:id/creditos', gasCloseoutController.getCreditos);
router.post('/gas-station/closeouts/:id/creditos', validate(closeoutCreditosSchema), gasCloseoutController.saveCreditos);
router.delete('/gas-station/closeouts/:id/creditos/:creditoId', gasCloseoutController.deleteCredito);
router.get('/gas-station/closeouts/:id/creditos/linkable-sales', gasCloseoutController.getLinkableCreditSales);
router.post('/gas-station/closeouts/:id/creditos/:creditoId/link-sale', gasCloseoutController.linkCreditoToSale);
router.delete('/gas-station/closeouts/:id/creditos/:creditoId/link-sale', gasCloseoutController.unlinkCreditoFromSale);

// Gas Station - Closeout Vales
router.get('/gas-station/closeouts/:id/vales', gasCloseoutController.getVales);
router.post('/gas-station/closeouts/:id/vales', validate(closeoutValesSchema), gasCloseoutController.saveVales);
router.delete('/gas-station/closeouts/:id/vales/:valeId', gasCloseoutController.deleteVale);

// Gas Station - Advances
router.get('/gas-station/advances', gasAdvanceController.getAdvances);
router.get('/gas-station/advances/report/pdf', gasAdvanceController.getAdvancesReportPDF);
router.post('/gas-station/advances', validate(gasAdvanceSchema), gasAdvanceController.createAdvance);
router.put('/gas-station/advances/:id', validate(gasAdvanceUpdateSchema), gasAdvanceController.updateAdvance);
router.delete('/gas-station/advances/:id', gasAdvanceController.deleteAdvance);
router.get('/gas-station/advances/:id/receipt/pdf', gasAdvanceController.getAdvanceReceiptPDF);
router.post('/gas-station/advances/:id/send-email', gasAdvanceController.sendAdvanceReceiptEmail);
router.get('/gas-station/advances/available/:cliente_id', gasAdvanceController.getAvailableAdvancesByClient);

// Gas Station - Closeout Anticipos Despachados
router.get('/gas-station/closeouts/:id/anticipos-desp', gasCloseoutController.getAnticiposDesp);
router.post('/gas-station/closeouts/:id/anticipos-desp', validate(closeoutAnticiposDespSchema), gasCloseoutController.saveAnticiposDesp);
router.delete('/gas-station/closeouts/:id/anticipos-desp/:anticipoId', gasCloseoutController.deleteAnticipoDesp);

// Gas Station - Trupput (prepago por galonaje)
router.get('/gas-station/trupput', gasTrupputController.getTrupput);
router.post('/gas-station/trupput', validate(gasTrupputSchema), gasTrupputController.createTrupput);
router.put('/gas-station/trupput/:id', validate(gasTrupputUpdateSchema), gasTrupputController.updateTrupput);
router.delete('/gas-station/trupput/:id', gasTrupputController.deleteTrupput);
router.get('/gas-station/trupput/available/:cliente_id', gasTrupputController.getAvailableTrupputByClient);

// Gas Station - Pedidos Web (RRS)
router.get('/gas-station/orders', gasOrderController.getGasOrders);
router.patch('/gas-station/orders/:id/seen', gasOrderController.markOrderAsSeen);
router.patch('/gas-station/orders/:id/receive', gasOrderController.receiveOrder);
router.get('/gas-station/orders/:id/vouchers', gasOrderController.getOrderVouchers);
router.get('/gas-station/orders/:id/transfer', gasOrderController.getOrderTransfer);
router.get('/gas-station/banks', gasOrderController.getBanks);
router.get('/gas-station/bank-accounts', gasOrderController.getBankAccounts);
router.get('/gas-station/vouchers/validate', gasOrderController.validateVoucher);

// Gas Station - Closeout Despachos Trupput
router.get('/gas-station/closeouts/:id/trupput-desp', gasCloseoutController.getTrupputDesp);
router.post('/gas-station/closeouts/:id/trupput-desp', validate(closeoutTrupputDespSchema), gasCloseoutController.saveTrupputDesp);
router.delete('/gas-station/closeouts/:id/trupput-desp/:despachoId', gasCloseoutController.deleteTrupputDesp);

// Print full closeout data & consolidated annexes PDF
router.get('/gas-station/closeouts/:id/print-full', gasCloseoutController.getCloseoutPrintData);
router.get('/gas-station/closeouts/:id/annexes-pdf', gasCloseoutController.getCloseoutAnnexesPDF);

// Send closeout to RRS external database
router.post('/gas-station/closeouts/:id/send-to-rrs', gasCloseoutController.sendToRrs);

// Gas Station - Ventas Comparacion & DTE Complementaria
router.get('/gas-station/closeouts/:id/ventas-comparacion', gasCloseoutController.getVentasComparacion);
router.post('/gas-station/closeouts/:id/generar-complementaria', gasCloseoutController.generarComplementaria);

// Gas Station - Reporte Ventas
router.get('/gas-station/reporte-ventas', gasReporteController.getReporteVentas);

// Gas Station - Reporte Detalle del Cierre
router.get('/gas-station/reports/closeout-detail/pdf', gasReporteController.getCloseoutDetailPDF);

// Gas Station - Reporte Inventario de Combustibles
router.get('/gas-station/reports/fuel-inventory/pdf', gasReporteController.getFuelInventoryPDF);

// Gas Station - Reporte Galonaje Vendido
router.get('/gas-station/reports/galonaje-vendido/pdf', gasReporteController.getGalonajeVendidoPDF);
router.get('/gas-station/reports/fuel-sales-summary/pdf', gasReporteController.getFuelSalesSummaryPDF);
router.get('/gas-station/reports/lubricants-sold/pdf', gasReporteController.getLubricantsSoldPDF);
router.get('/gas-station/reports/lubricants-comparison/pdf', gasReporteController.getLubricantsComparisonReport);
router.get('/gas-station/reports/complementarias/data', gasReporteController.getComplementariasReportData);
router.get('/gas-station/reports/complementarias/pdf', gasReporteController.getComplementariasReportPDF);
router.get('/gas-station/reports/ventas-analytics/data', gasReporteController.getVentasLecturasAnalyticsData);
router.get('/gas-station/reports/ventas-analytics/pdf', gasReporteController.getVentasLecturasAnalyticsPDF);

// Gas Station - Remesa Deliveries
router.get('/gas-station/remesas/pending', gasRemesaDeliveryController.getPendingRemesas);
router.get('/gas-station/remesa-deliveries', gasRemesaDeliveryController.getDeliveries);
router.post('/gas-station/remesa-deliveries', validate(gasRemesaDeliverySchema), gasRemesaDeliveryController.createDelivery);
router.put('/gas-station/remesa-deliveries/:id', validate(gasRemesaDeliveryUpdateSchema), gasRemesaDeliveryController.updateDelivery);
router.get('/gas-station/remesa-deliveries/:id', gasRemesaDeliveryController.getDelivery);
router.put('/gas-station/remesa-deliveries/:id/entregar', gasRemesaDeliveryController.entregarDelivery);
router.put('/gas-station/remesa-deliveries/:id/revertir-entregado', gasRemesaDeliveryController.revertirEntregado);
router.post('/gas-station/remesa-deliveries/:id/send-to-rrs', gasRemesaDeliveryController.resendToRrs);
router.get('/gas-station/remesa-deliveries/:id/pdf', gasRemesaDeliveryController.getDeliveryPdf);
router.delete('/gas-station/remesa-deliveries/:id', gasRemesaDeliveryController.deleteDelivery);

// Gas Station - Coupon Liquidations (Sistema vs Físicos)
router.get('/gas-station/coupon-liquidations/pending-cupones', gasCouponLiquidationController.getPendingCupones);
router.get('/gas-station/coupon-liquidations', gasCouponLiquidationController.getLiquidaciones);
router.post('/gas-station/coupon-liquidations', checkPermission('manage_gas_coupon_liquidation'), validate(gasCouponLiquidationSchema), gasCouponLiquidationController.createLiquidacion);
router.get('/gas-station/coupon-liquidations/:id', gasCouponLiquidationController.getLiquidacionById);
router.put('/gas-station/coupon-liquidations/:id', checkPermission('manage_gas_coupon_liquidation'), validate(gasCouponLiquidationUpdateSchema), gasCouponLiquidationController.updateLiquidacion);
router.delete('/gas-station/coupon-liquidations/:id', checkPermission('manage_gas_coupon_liquidation'), gasCouponLiquidationController.deleteLiquidacion);
router.get('/gas-station/coupon-liquidations/:id/pdf', gasCouponLiquidationController.exportPDF);
router.get('/gas-station/coupon-liquidations/:id/excel', gasCouponLiquidationController.exportExcel);

// Control de Pozo - Servicios
router.get('/pozo/servicios', checkPermission(['manage_pozo_servicios', 'manage_pozo_despachos', 'manage_pozo_corte']), pozoController.getServicios);
router.post('/pozo/servicios', checkPermission('manage_pozo_servicios'), validate(pozoServicioSchema), pozoController.createServicio);
router.put('/pozo/servicios/:id', checkPermission('manage_pozo_servicios'), validate(pozoServicioUpdateSchema), pozoController.updateServicio);
router.delete('/pozo/servicios/:id', checkPermission('manage_pozo_servicios'), pozoController.deleteServicio);

// Control de Pozo - Despachos
router.get('/pozo/despachos/ultimo-odometro', checkPermission(['manage_pozo_despachos', 'manage_pozo_corte']), pozoController.getUltimoOdometro);
router.get('/pozo/despachos', checkPermission(['manage_pozo_despachos', 'manage_pozo_corte']), pozoController.getDespachos);
router.get('/pozo/despachos/:id', checkPermission(['manage_pozo_despachos', 'manage_pozo_corte']), pozoController.getDespacho);
router.post('/pozo/despachos', checkPermission('manage_pozo_despachos'), validate(pozoDespachoSchema), pozoController.createDespacho);
router.put('/pozo/despachos/:id', checkPermission('manage_pozo_despachos'), validate(pozoDespachoUpdateSchema), pozoController.updateDespacho);
router.delete('/pozo/despachos/:id', checkPermission('manage_pozo_despachos'), pozoController.deleteDespacho);

// Control de Pozo - Cortes
router.get('/pozo/cortes', checkPermission('manage_pozo_corte'), pozoController.getCortes);
router.get('/pozo/cortes/consultar', checkPermission('manage_pozo_corte'), pozoController.consultarCorte);
router.post('/pozo/cortes', checkPermission('manage_pozo_corte'), validate(pozoCorteSchema), pozoController.saveCorte);
router.get('/pozo/cortes/:id', checkPermission('manage_pozo_corte'), pozoController.getCorte);
router.delete('/pozo/cortes/:id', checkPermission('manage_pozo_corte'), pozoController.deleteCorte);
router.post('/pozo/cortes/:id/close', checkPermission('manage_pozo_corte'), pozoController.closeCorte);
router.post('/pozo/cortes/:id/reopen', checkPermission('close_pozo_cortes'), pozoController.reopenCorte);
router.put('/pozo/cortes/:id/odometro-final', checkPermission('manage_pozo_corte'), validate(pozoCorteOdometroSchema), pozoController.updateCorteOdometroFinal);

router.get('/pozo/entregas-efectivo', checkPermission('manage_pozo_entregas_efectivo'), pozoController.getEntregasEfectivo);
router.get('/pozo/entregas-efectivo/pendiente', checkPermission('manage_pozo_entregas_efectivo'), pozoController.getPendienteEntregas);
router.post('/pozo/entregas-efectivo', checkPermission('manage_pozo_entregas_efectivo'), validate(pozoEntregaEfectivoSchema), pozoController.createEntregaEfectivo);
router.put('/pozo/entregas-efectivo/:id', checkPermission('manage_pozo_entregas_efectivo'), validate(pozoEntregaEfectivoUpdateSchema), pozoController.updateEntregaEfectivo);
router.delete('/pozo/entregas-efectivo/:id', checkPermission('manage_pozo_entregas_efectivo'), pozoController.deleteEntregaEfectivo);

// Control de Pozo - Cuotas Anuales (m³) y Reporte PDF/Excel
router.get('/pozo/cuotas/resumen', pozoController.getCuotaResumen);
router.get('/pozo/cuotas', pozoController.getCuotas);
router.post('/pozo/cuotas', checkPermission(['manage_pozo_cuotas', 'manage_pozo_corte', 'manage_pozo_despachos']), validate(pozoCuotaSchema), pozoController.createCuota);
router.put('/pozo/cuotas/:id', checkPermission(['manage_pozo_cuotas', 'manage_pozo_corte', 'manage_pozo_despachos']), validate(pozoCuotaUpdateSchema), pozoController.updateCuota);
router.delete('/pozo/cuotas/:id', checkPermission(['manage_pozo_cuotas']), pozoController.deleteCuota);
router.get('/pozo/reporte', checkPermission(['view_pozo_report', 'manage_pozo_corte', 'manage_pozo_cuotas']), pozoController.getPozoReport);

// RRHH - AFPs
router.get('/rh/afps', rhAfpController.getAfps);
router.post('/rh/afps', rhAfpController.createAfp);
router.put('/rh/afps/:id', rhAfpController.updateAfp);
router.delete('/rh/afps/:id', rhAfpController.deleteAfp);

// RRHH - Cargos
router.get('/rh/cargos', rhCargoController.getCargos);
router.post('/rh/cargos', rhCargoController.createCargo);
router.put('/rh/cargos/:id', rhCargoController.updateCargo);
router.delete('/rh/cargos/:id', rhCargoController.deleteCargo);

// RRHH - Descuentos Programados
router.get('/rh/descuentos-programados', rhDescuentoController.getDescuentos);
router.post('/rh/descuentos-programados', validate(rhDescuentoProgramadoSchema), rhDescuentoController.createDescuento);
router.put('/rh/descuentos-programados/:id', rhDescuentoController.updateDescuento);
router.delete('/rh/descuentos-programados/:id', rhDescuentoController.deleteDescuento);

// RRHH - Departamentos
router.get('/rh/departamentos', rhDepartamentoController.getDepartamentos);
router.post('/rh/departamentos', rhDepartamentoController.createDepartamento);
router.put('/rh/departamentos/:id', rhDepartamentoController.updateDepartamento);
router.delete('/rh/departamentos/:id', rhDepartamentoController.deleteDepartamento);

// RRHH - Tasas de AFP
router.get('/rh/afp-tasas', rhAfpTasaController.getAfpTasas);
router.post('/rh/afp-tasas', rhAfpTasaController.createAfpTasa);
router.put('/rh/afp-tasas/:id', rhAfpTasaController.updateAfpTasa);
router.delete('/rh/afp-tasas/:id', rhAfpTasaController.deleteAfpTasa);

// RRHH - Tasas de ISSS
router.get('/rh/isss-tasas', rhIsssTasaController.getIsssTasas);
router.post('/rh/isss-tasas', rhIsssTasaController.createIsssTasa);
router.put('/rh/isss-tasas/:id', rhIsssTasaController.updateIsssTasa);
router.delete('/rh/isss-tasas/:id', rhIsssTasaController.deleteIsssTasa);

// RRHH - Configuración de Renta (ISR)
router.get('/rh/renta-config', rhRentaConfigController.getRentaConfigs);
router.get('/rh/renta-config/:id', rhRentaConfigController.getRentaConfig);
router.post('/rh/renta-config', rhRentaConfigController.createRentaConfig);
router.put('/rh/renta-config/:id', rhRentaConfigController.updateRentaConfig);
router.delete('/rh/renta-config/:id', rhRentaConfigController.deleteRentaConfig);

// RRHH - Configuración de Aguinaldo
router.get('/rh/aguinaldo-config', rhAguinaldoConfigController.getAguinaldoConfigs);
router.get('/rh/aguinaldo-config/:id', rhAguinaldoConfigController.getAguinaldoConfig);
router.post('/rh/aguinaldo-config', rhAguinaldoConfigController.createAguinaldoConfig);
router.put('/rh/aguinaldo-config/:id', rhAguinaldoConfigController.updateAguinaldoConfig);
router.delete('/rh/aguinaldo-config/:id', rhAguinaldoConfigController.deleteAguinaldoConfig);

// RRHH - Salario Mínimo
router.get('/rh/salario-minimo', rhSalarioMinimoController.getSalarioMinimoConfigs);
router.post('/rh/salario-minimo', rhSalarioMinimoController.createSalarioMinimoConfig);
router.put('/rh/salario-minimo/:id', rhSalarioMinimoController.updateSalarioMinimoConfig);
router.delete('/rh/salario-minimo/:id', rhSalarioMinimoController.deleteSalarioMinimoConfig);

// RRHH - Tipos de Contrato
router.get('/rh/tipos-contrato', rhTipoContratoController.getTiposContrato);
router.post('/rh/tipos-contrato', rhTipoContratoController.createTipoContrato);
router.put('/rh/tipos-contrato/:id', rhTipoContratoController.updateTipoContrato);
router.delete('/rh/tipos-contrato/:id', rhTipoContratoController.deleteTipoContrato);

// RRHH - Cuentas de Planillas
router.get('/rh/cuentas-planillas', rhCuentaPlanillaController.getCuentasPlanillas);
router.get('/rh/cuentas-planillas/next-orden', rhCuentaPlanillaController.getNextOrden);
router.post('/rh/cuentas-planillas', rhCuentaPlanillaController.createCuentaPlanilla);
router.put('/rh/cuentas-planillas/:id', rhCuentaPlanillaController.updateCuentaPlanilla);
router.delete('/rh/cuentas-planillas/:id', rhCuentaPlanillaController.deleteCuentaPlanilla);

// RRHH - Configuracion (Responsable y Sello)
router.get('/rh/config', rhConfigController.getConfig);
router.put('/rh/config', upload.fields([{ name: 'firma', maxCount: 1 }, { name: 'sello', maxCount: 1 }]), rhConfigController.updateConfig);
router.get('/rh/config/banco-formatos', rhConfigController.getBancoFormatosConfig);
router.put('/rh/config/banco-formatos', rhConfigController.updateBancoFormatosConfig);

// RRHH - Empleados
router.get('/rh/empleados', rhEmpleadoController.getEmpleados);
router.get('/rh/empleados/next-code', rhEmpleadoController.getNextCode);
router.post('/rh/empleados', validate(empleadoSchema), rhEmpleadoController.createEmpleado);
router.get('/rh/empleados/:id', rhEmpleadoController.getEmpleado);
router.put('/rh/empleados/:id', validate(empleadoUpdateSchema), rhEmpleadoController.updateEmpleado);
router.delete('/rh/empleados/:id', rhEmpleadoController.deleteEmpleado);

// RRHH - Empleado Descuentos Programados
router.get('/rh/empleados/:id/descuentos', rhEmpleadoController.getDescuentos);
router.post('/rh/empleados/:id/descuentos', validate(rhEmpleadoDescuentoSchema), rhEmpleadoController.createDescuento);
router.put('/rh/empleados/:id/descuentos/:did', validate(rhEmpleadoDescuentoSchema), rhEmpleadoController.updateDescuento);
router.delete('/rh/empleados/:id/descuentos/:did', rhEmpleadoController.deleteDescuento);

// RRHH - Empleado Indemnizaciones
router.get('/rh/empleados/:id/historial-indemnizaciones', rhEmpleadoController.getHistorialIndemnizaciones);
router.get('/rh/empleados/:id/indemnizaciones', rhEmpleadoController.getIndemnizaciones);
router.post('/rh/empleados/:id/indemnizaciones', rhEmpleadoController.createIndemnizacion);
router.delete('/rh/empleados/:id/indemnizaciones/:iid', rhEmpleadoController.deleteIndemnizacion);

// RRHH - Empleado Ausencias
router.get('/rh/empleados/:id/ausencias', rhEmpleadoController.getAusencias);
router.post('/rh/empleados/:id/ausencias', rhEmpleadoController.createAusencia);
router.put('/rh/empleados/:id/ausencias/:aid', rhEmpleadoController.updateAusencia);
router.delete('/rh/empleados/:id/ausencias/:aid', rhEmpleadoController.deleteAusencia);

// RRHH - Acciones de Personal / Amonestaciones
router.get('/rh/acciones-personal/infracciones', rhAccionPersonalController.getInfraccionesCatalogo);
router.get('/rh/acciones-personal', rhAccionPersonalController.getAcciones);
router.post('/rh/acciones-personal', validate(accionPersonalSchema), rhAccionPersonalController.createAccion);
router.get('/rh/acciones-personal/:id', rhAccionPersonalController.getAccion);
router.put('/rh/acciones-personal/:id', validate(accionPersonalUpdateSchema), rhAccionPersonalController.updateAccion);
router.delete('/rh/acciones-personal/:id', rhAccionPersonalController.deleteAccion);
router.get('/rh/acciones-personal/:id/pdf', rhAccionPersonalController.exportPDF);

// RRHH - Contratos Laborales
router.get('/rh/contratos-laborales/patrono-defaults', rhContratoLaboralController.getPatronoDefaults);
router.get('/rh/contratos-laborales', rhContratoLaboralController.getContratos);
router.post('/rh/contratos-laborales', validate(contratoLaboralSchema), rhContratoLaboralController.createContrato);
router.get('/rh/contratos-laborales/:id', rhContratoLaboralController.getContrato);
router.put('/rh/contratos-laborales/:id', validate(contratoLaboralUpdateSchema), rhContratoLaboralController.updateContrato);
router.delete('/rh/contratos-laborales/:id', rhContratoLaboralController.deleteContrato);
router.get('/rh/contratos-laborales/:id/pdf', rhContratoLaboralController.exportPDF);

// RRHH - Planilla de Vacaciones
router.get('/rh/planilla-vacaciones/calcular', rhPlanillaVacacionesController.calcular);
router.get('/rh/planilla-vacaciones/empleado/:id', rhPlanillaVacacionesController.getEmpleadoData);
router.get('/rh/planilla-vacaciones/ultima/:empleado_id', rhPlanillaVacacionesController.getUltimaVacacion);
router.get('/rh/planilla-vacaciones/elegibles', rhPlanillaVacacionesController.getElegibles);
router.get('/rh/planilla-vacaciones', rhPlanillaVacacionesController.getPlanillas);
router.post('/rh/planilla-vacaciones', validate(planillaVacacionesSchema), rhPlanillaVacacionesController.createPlanilla);
router.get('/rh/planilla-vacaciones/:id/pdf', rhPlanillaVacacionesController.exportPDF);
router.get('/rh/planilla-vacaciones/:id', rhPlanillaVacacionesController.getPlanilla);
router.put('/rh/planilla-vacaciones/:id', validate(planillaVacacionesUpdateSchema), rhPlanillaVacacionesController.updatePlanilla);
router.delete('/rh/planilla-vacaciones/:id', rhPlanillaVacacionesController.deletePlanilla);

// RRHH - Planilla de Liquidaciones
router.get('/rh/planilla-liquidaciones/calcular', rhPlanillaLiquidacionesController.calcular);
router.get('/rh/planilla-liquidaciones/empleado/:id', rhPlanillaLiquidacionesController.getEmpleadoData);
router.get('/rh/planilla-liquidaciones/ultima/:empleado_id', rhPlanillaLiquidacionesController.getUltimaLiquidacion);
router.get('/rh/planilla-liquidaciones', rhPlanillaLiquidacionesController.getLiquidaciones);
router.post('/rh/planilla-liquidaciones', rhPlanillaLiquidacionesController.createLiquidacion);
router.get('/rh/planilla-liquidaciones/:id/pdf', rhPlanillaLiquidacionesController.exportPDF);
router.get('/rh/planilla-liquidaciones/:id/finiquito', rhPlanillaLiquidacionesController.exportFiniquito);
router.get('/rh/planilla-liquidaciones/:id/acuerdo-pago', rhPlanillaLiquidacionesController.exportAcuerdoPago);
router.get('/rh/planilla-liquidaciones/:id', rhPlanillaLiquidacionesController.getLiquidacion);
router.put('/rh/planilla-liquidaciones/:id', rhPlanillaLiquidacionesController.updateLiquidacion);
router.delete('/rh/planilla-liquidaciones/:id', rhPlanillaLiquidacionesController.deleteLiquidacion);

// RRHH - Honorarios y Servicios
router.get('/rh/honorarios/next-code', rhHonorariosController.getNextCode);
router.get('/rh/honorarios', rhHonorariosController.getHonorarios);
router.post('/rh/honorarios', rhHonorariosController.createHonorario);
router.get('/rh/honorarios/:id/pdf', rhHonorariosController.exportPDF);
router.get('/rh/honorarios/:id', rhHonorariosController.getHonorario);
router.put('/rh/honorarios/:id', rhHonorariosController.updateHonorario);
router.delete('/rh/honorarios/:id', rhHonorariosController.deleteHonorario);

// RRHH - Planilla de Aguinaldos
router.get('/rh/planilla-aguinaldos/calcular', rhPlanillaAguinaldosController.calcular);
router.get('/rh/planilla-aguinaldos/resumen', rhPlanillaAguinaldosController.getResumen);
router.get('/rh/planilla-aguinaldos/pdf', rhPlanillaAguinaldosController.exportPDF);
router.get('/rh/planilla-aguinaldos/recibos', rhPlanillaAguinaldosController.exportRecibos);
router.get('/rh/planilla-aguinaldos', rhPlanillaAguinaldosController.getPlanilla);
router.post('/rh/planilla-aguinaldos', validate(planillaAguinaldosSchema), rhPlanillaAguinaldosController.savePlanilla);
router.delete('/rh/planilla-aguinaldos/periodo', rhPlanillaAguinaldosController.deletePeriodo);

// RRHH - Planilla 25 (Quincena 25)
router.get('/rh/planilla-quincena25/calcular', rhPlanillaQuincena25Controller.calcular);
router.get('/rh/planilla-quincena25/resumen', rhPlanillaQuincena25Controller.getResumen);
router.get('/rh/planilla-quincena25/pdf', rhPlanillaQuincena25Controller.exportPDF);
router.get('/rh/planilla-quincena25/recibos', rhPlanillaQuincena25Controller.exportRecibos);
router.get('/rh/planilla-quincena25/export-banco', rhPlanillaQuincena25Controller.exportBanco);
router.get('/rh/planilla-quincena25/export-hacienda', rhPlanillaQuincena25Controller.exportHaciendaF14);
router.get('/rh/planilla-quincena25', rhPlanillaQuincena25Controller.getPlanilla);
router.post('/rh/planilla-quincena25', rhPlanillaQuincena25Controller.savePlanilla);
router.post('/rh/planilla-quincena25/cerrar-periodo', rhPlanillaQuincena25Controller.cerrarPeriodo);
router.post('/rh/planilla-quincena25/reabrir-periodo', rhPlanillaQuincena25Controller.reabrirPeriodo);
router.delete('/rh/planilla-quincena25/periodo', rhPlanillaQuincena25Controller.deletePeriodo);

// RRHH - Planillas Quincenales
router.get('/rh/planillas/cuentas-activas', rhPlanillaController.getCuentasActivas);
router.get('/rh/planillas/abiertas', rhPlanillaController.getPlanillasAbiertas);
router.post('/rh/planillas/calcular', rhPlanillaController.calcular);
router.post('/rh/planillas/generar', rhPlanillaController.generarPlanilla);
router.post('/rh/planillas/sincronizar', rhPlanillaController.sincronizarPlanilla);
router.post('/rh/planillas/sincronizar-comisiones-huevo', rhPlanillaController.syncIndustrialCommissions);
router.get('/rh/planillas/cortes-biometricos', rhPlanillaController.getCortesBiometricos);
router.get('/rh/planillas/cortes-biometricos/:corteId/preview', rhPlanillaController.previewCorteBiometrico);
router.post('/rh/planillas/aplicar-corte-biometrico', rhPlanillaController.aplicarCorteBiometrico);
router.get('/rh/planillas/grupos', rhPlanillaController.getGruposPlanilla);
router.get('/rh/planillas/recibos-masivos', rhPlanillaController.exportRecibosMasivos);
router.post('/rh/planillas/cerrar-periodo', rhPlanillaController.cerrarPeriodo);
router.post('/rh/planillas/eliminar-periodo', rhPlanillaController.eliminarPeriodo);
router.get('/rh/planillas/empleado/:id', rhPlanillaController.getEmpleadoData);
router.get('/rh/planillas/reporte-pdf', rhPlanillaController.exportPlanillaReportePDF);
router.get('/rh/planillas', rhPlanillaController.getPlanillas);
router.post('/rh/planillas', rhPlanillaController.createPlanilla);
router.get('/rh/planillas/:id/pdf', rhPlanillaController.exportPDF);
router.get('/rh/planillas/:id/recibo', rhPlanillaController.exportRecibo);
router.get('/rh/planillas/:id', rhPlanillaController.getPlanilla);
router.put('/rh/planillas/:id', rhPlanillaController.updatePlanilla);
router.delete('/rh/planillas/:id', rhPlanillaController.deletePlanilla);
router.post('/rh/planillas/:id/pagar', rhPlanillaController.pagarPlanilla);

// RRHH - Reportes
router.get('/rh/reportes/catalogos', rhReportesController.getReportesCatalogos);
router.get('/rh/reportes/isss', rhReportesController.getPlanillaIsssReport);
router.get('/rh/reportes/afp', rhReportesController.getPlanillaAfpReport);
router.get('/rh/reportes/renta', rhReportesController.getInformeRentaReport);
router.get('/rh/reportes/constancia-sueldo', rhReportesController.getConstanciaSueldo);
router.get('/rh/reportes/carta-renta', rhReportesController.getCartaRenta);
router.get('/rh/reportes/empleados', rhReportesController.getListadoEmpleadosReport);
router.get('/rh/reportes/insaforp', rhReportesController.getPlanillaInsaforpReport);
router.get('/rh/reportes/costo-laboral', rhReportesController.getCostoLaboralReport);
router.get('/rh/reportes/descuentos-terceros', rhReportesController.getDescuentosTercerosReport);
router.get('/rh/reportes/horas-extras', rhReportesController.getHorasExtrasReport);
router.get('/rh/reportes/acciones-personal', rhReportesController.getAccionesPersonalReport);
router.get('/rh/reportes/pasivos-laborales', rhReportesController.getPasivosLaboralesReport);
router.get('/rh/reportes/control-vacaciones', rhReportesController.getControlVacacionesReport);
router.get('/rh/reportes/rotacion-personal', rhReportesController.getRotacionPersonalReport);

// Marcador Digital Biométrico (Recursos Humanos)
router.get('/rh/biometric/devices', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getDevices);
router.post('/rh/biometric/devices', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.saveDevice);
router.post('/rh/biometric/devices/:id/regenerate-key', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.regenerateAgentKey);
router.post('/rh/biometric/devices/:id/update-policy', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.setUpdatePolicy);
router.post('/rh/biometric/devices/:id/request-update', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.requestDeviceUpdate);
router.get('/rh/biometric/devices/:id/download-config', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.downloadConfig);
router.get('/rh/biometric/devices/:id/download-updater-bat', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.downloadUpdaterBat);
router.get('/rh/biometric/agent/download-bat', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.downloadBat);
router.get('/rh/biometric/agent/download-stop-bat', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.downloadStopBat);
router.get('/rh/biometric/agent/download-service-bat', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.downloadServiceBat);
router.get('/rh/biometric/agent/download-script', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.downloadAgentScript);
router.get('/rh/biometric/clock-users', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getClockUsersComparison);
router.post('/rh/biometric/clock-users/link', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.linkClockUser);
router.post('/rh/biometric/cleanup-invalid-dates', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.cleanupInvalidDates);
router.get('/rh/biometric/attendance-logs', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getAttendanceLogs);
router.post('/rh/biometric/manual-punch', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.createManualPunch);
router.put('/rh/biometric/manual-punch/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.updateManualPunch);
router.delete('/rh/biometric/manual-punch/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.deleteManualPunch);
router.get('/rh/biometric/settings', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getSettings);
router.post('/rh/biometric/settings', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.updateSettings);
router.get('/rh/biometric/shifts', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getShifts);
router.post('/rh/biometric/shifts', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.saveShift);
router.delete('/rh/biometric/shifts/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.deleteShift);
router.get('/rh/biometric/employee-shifts', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getEmployeeShifts);
router.post('/rh/biometric/employee-shifts/:employeeId', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.assignEmployeeShift);
router.get('/rh/biometric/holidays', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getHolidays);
router.post('/rh/biometric/holidays', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.saveHoliday);
router.delete('/rh/biometric/holidays/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.deleteHoliday);
router.post('/rh/biometric/holidays/:id/toggle', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.toggleHoliday);
router.get('/rh/biometric/overtime-employees', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getOvertimeEmployees);
router.post('/rh/biometric/overtime-employees/batch', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.batchUpdateOvertimeExemptions);
router.post('/rh/biometric/overtime-employees/:employeeId', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.updateEmployeeOvertimeExemption);
router.get('/rh/biometric/omit-employees', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getBiometricOmitEmployees);
router.post('/rh/biometric/omit-employees/batch', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.batchUpdateBiometricOmit);
router.post('/rh/biometric/omit-employees/:employeeId', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.updateEmployeeBiometricOmit);
router.post('/rh/biometric/reclassify', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.reclassifyPunches);
router.get('/rh/biometric/report', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getAttendanceReport);
router.get('/rh/biometric/report/export', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.exportAttendanceReport);
router.get('/rh/biometric/cortes/summary', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getPendingOvertimeSummary);
router.get('/rh/biometric/cortes/daily-overtime', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getDailyOvertimeRows);
router.put('/rh/biometric/cortes/overtime-entry', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.updateOvertimeEntry);
router.post('/rh/biometric/cortes/overtime-batch', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.batchUpdateOvertimeEntries);
router.post('/rh/biometric/cortes/freeze', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.freezePeriod);
router.get('/rh/biometric/cortes', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getCortesList);
router.get('/rh/biometric/cortes/:id/export', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.exportCorteReport);
router.post('/rh/biometric/cortes/:id/unfreeze', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.unfreezeCorte);
router.delete('/rh/biometric/cortes/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.deleteCorte);
router.post('/rh/biometric/cortes/:id/recalculate', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.recalculateCorte);
router.get('/rh/biometric/zk-import/folders', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getZkFolders);
router.post('/rh/biometric/zk-import/preview', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.previewZkFolder);
router.post('/rh/biometric/zk-import/import', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.importZkFolder);
router.get('/rh/biometric/zk-import/export-excel', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.exportZkConsolidatedExcel);
router.get('/rh/biometric/absences/catalog', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getAbsenceCatalog);
router.get('/rh/biometric/absences/daily-radar', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getDailyAttendanceRadar);
router.get('/rh/biometric/absences', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.getBiometricAbsences);
router.post('/rh/biometric/absences', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.createBiometricAbsence);
router.put('/rh/biometric/absences/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.updateBiometricAbsence);
router.patch('/rh/biometric/absences/:id/authorize', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.authorizeBiometricAbsence);
router.delete('/rh/biometric/absences/:id', tenantMiddleware, checkPermission('manage_rh_biometric_attendance'), rhBiometricController.deleteBiometricAbsence);


router.get('/logs/stream/:service', verifyToken, checkPermission('manage_server_terminal'), settingsController.streamLogs);

// FilPro DTE Integration
router.get('/filpro/config', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.getConnection);
router.post('/filpro/config', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.saveConnection);
router.post('/filpro/test', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.testConnection);
router.post('/filpro/preview-day', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.previewDay);
router.post('/filpro/sync-day', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.syncDay);
router.post('/filpro/sync-day-stream', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.syncDayStream);
router.get('/filpro/logs', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.getLogs);
router.get('/filpro/dte-detail/:uuid', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.getDteDetail);
router.get('/filpro/mappings', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.getMappings);
router.post('/filpro/mappings', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.saveMapping);
router.delete('/filpro/mappings/:id', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.deleteMapping);
router.post('/filpro/revert-dte', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.revertDte);
router.post('/filpro/revert-day', verifyToken, tenantMiddleware, checkPermission('manage_filpro_sync'), filproController.revertDay);

// Sistema Energético (Growatt + GESS SolarWeb)
router.get('/energy/locations', verifyToken, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.getLocations);
router.get('/energy/live', verifyToken, tenantMiddleware, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.getLive);
router.post('/energy/sync', verifyToken, tenantMiddleware, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.syncNow);
router.get('/energy/history', verifyToken, tenantMiddleware, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.getHistory);
router.get('/energy/daily-summary', verifyToken, tenantMiddleware, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.getDailySummaries);
router.get('/energy/config', verifyToken, tenantMiddleware, checkPermission('manage_energy_config'), energySystemController.getConfig);
router.put('/energy/config', verifyToken, tenantMiddleware, checkPermission('manage_energy_config'), energySystemController.updateConfig);
router.get('/energy/analytics', verifyToken, tenantMiddleware, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.getAnalytics);
router.get('/energy/analytics/report', verifyToken, tenantMiddleware, checkPermission(['manage_energy_system', 'manage_energy_config', 'view_dashboard_energy']), energySystemController.getAnalyticsReport);

// Notifications
router.use('/notifications', notificationRoutes);

// WhatsApp
router.use('/whatsapp', whatsappRoutes);

// Restaurant Module (Comandas, KDS, Mesas)
router.use('/restaurant', restaurantRoutes);

// AI Agent Background Tasks
router.use('/agent-tasks', agentTaskRoutes);

// CCTV / Monitoreo de Cámaras
// Visualización: SuperAdmin, Admin o cualquier rol con permiso view_cctv_cameras asignado en Roles.
// Configuración de grabadores/cámaras/agentes: EXCLUSIVA de SuperAdmin y Admin.
const allowCctvView = (req, res, next) => {
    if (req.user && (req.user.role === 'SuperAdmin' || req.user.role === 'Admin')) {
        return next();
    }
    return checkPermission('view_cctv_cameras')(req, res, next);
};
const allowCctvAdmin = checkRole(['SuperAdmin', 'Admin']);

router.get('/cctv/branches', allowCctvView, cctvController.listBranchesWithCctv);
router.get('/cctv/devices', allowCctvView, cctvController.listDevices);
router.get('/cctv/cameras', allowCctvView, cctvController.listCameras);
router.post('/cctv/stream-token', allowCctvView, cctvController.createStreamToken);
router.get('/cctv/cameras/:id/snapshot', allowCctvView, cctvController.captureSnapshot);
router.get('/cctv/cameras/:id/recording-days', allowCctvView, cctvController.getRecordingDays);
router.post('/cctv/cameras/:id/recordings', allowCctvView, cctvController.searchRecordings);
router.post('/cctv/cameras/:id/download-clip', allowCctvView, cctvController.downloadClip);
router.get('/cctv/agent/status', allowCctvView, cctvController.getAgentStatus);
router.post('/cctv/branches/:branchId/health-check', allowCctvView, cctvController.runBranchHealthCheck);

router.post('/cctv/devices', allowCctvAdmin, cctvController.createDevice);
router.put('/cctv/devices/:id', allowCctvAdmin, cctvController.updateDevice);
router.delete('/cctv/devices/:id', allowCctvAdmin, cctvController.deleteDevice);
router.post('/cctv/devices/:id/sync-channels', allowCctvAdmin, cctvController.syncDeviceChannels);
router.post('/cctv/devices/:id/probe', allowCctvAdmin, cctvController.probeDevice);
router.put('/cctv/cameras/:id', allowCctvAdmin, cctvController.updateCamera);
router.delete('/cctv/cameras/:id', allowCctvAdmin, cctvController.deleteCamera);
router.post('/cctv/agent/rotate-key', allowCctvAdmin, cctvController.rotateKey);
router.get('/cctv/agent/package.zip', allowCctvAdmin, cctvController.downloadPackageZip);

// Agente Unificado SIPE (Impresión POS + Auto-Líder Fusion / CCTV / Biométrico por sucursal)
const allowLocalAgents = (req, res, next) => {
    if (req.user && (req.user.role === 'SuperAdmin' || req.user.role === 'Admin')) {
        return next();
    }
    return checkPermission('manage_local_agents')(req, res, next);
};
router.get('/sipe-agent/branches', allowLocalAgents, sipeAgentController.listBranches);
router.get('/sipe-agent/status', allowLocalAgents, sipeAgentController.getBranchStatus);
router.get('/sipe-agent/package.zip', allowLocalAgents, sipeAgentController.downloadPackageZip);
router.post('/sipe-agent/set-leader', allowLocalAgents, sipeAgentController.setPreferredLeader);
router.post('/sipe-agent/update-all', allowLocalAgents, sipeAgentController.triggerUpdateAll);
router.post('/sipe-agent/rotate-key', allowLocalAgents, sipeAgentController.rotateKey);

// Support Tickets System
router.use('/tickets', ticketRoutes);

module.exports = router;
