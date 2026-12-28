const cctvCore = require('./cctv/cctvCore.controller');
const cctvCameras = require('./cctv/cctvCameras.controller');
const cctvStream = require('./cctv/cctvStream.controller');
const cctvAgentDownload = require('./cctv/cctvAgentDownload.controller');

module.exports = {
    ...cctvCore,
    ...cctvCameras,
    ...cctvStream,
    ...cctvAgentDownload
};
