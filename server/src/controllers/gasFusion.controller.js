const gasFusionCore = require('./gasFusion/gasFusionCore.controller');
const gasFusionMonitor = require('./gasFusion/gasFusionMonitor.controller');

module.exports = {
    ...gasFusionCore,
    ...gasFusionMonitor
};
