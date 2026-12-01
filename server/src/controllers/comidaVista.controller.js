const comidaVistaSections = require('./comidaVista/comidaVistaSections.controller');
const comidaVistaItems = require('./comidaVista/comidaVistaItems.controller');

module.exports = {
    getPosMenu: comidaVistaSections.getPosMenu,
    getAdminData: comidaVistaSections.getAdminData,
    createSection: comidaVistaSections.createSection,
    updateSection: comidaVistaSections.updateSection,
    deleteSection: comidaVistaSections.deleteSection,
    ...comidaVistaItems
};
