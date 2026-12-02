const zlib = require('zlib');

// Tabla CRC32 precalculada para generar archivos ZIP estandar sin dependencias externas
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    const dosTime = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f);
    const dosDate = (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
    return { dosTime, dosDate };
}

/**
 * Empaqueta un arreglo [{ name, content }] en un Buffer ZIP estandar (Deflate + UTF-8).
 * @param {Array<{ name: string, content: Buffer|string }>} entries
 * @returns {Buffer}
 */
function createZipBuffer(entries = []) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const { dosTime, dosDate } = getDosDateTime();

    for (const entry of entries) {
        const nameBuf = Buffer.from(String(entry.name || 'file.txt'), 'utf8');
        const rawBuf = Buffer.isBuffer(entry.content)
            ? entry.content
            : Buffer.from(String(entry.content || ''), 'utf8');

        const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
        const useStore = deflated.length >= rawBuf.length;
        const compBuf = useStore ? rawBuf : deflated;
        const method = useStore ? 0 : 8;
        const crc = crc32(rawBuf);

        // Local File Header (30 bytes + name)
        const localHdr = Buffer.alloc(30);
        localHdr.writeUInt32LE(0x04034b50, 0);
        localHdr.writeUInt16LE(20, 4); // Version needed 2.0
        localHdr.writeUInt16LE(0x0800, 6); // UTF-8 flag
        localHdr.writeUInt16LE(method, 8);
        localHdr.writeUInt16LE(dosTime, 10);
        localHdr.writeUInt16LE(dosDate, 12);
        localHdr.writeUInt32LE(crc, 14);
        localHdr.writeUInt32LE(compBuf.length, 18);
        localHdr.writeUInt32LE(rawBuf.length, 22);
        localHdr.writeUInt16LE(nameBuf.length, 26);
        localHdr.writeUInt16LE(0, 28);

        localParts.push(localHdr, nameBuf, compBuf);

        // Central Directory File Header (46 bytes + name)
        const cdHdr = Buffer.alloc(46);
        cdHdr.writeUInt32LE(0x02014b50, 0);
        cdHdr.writeUInt16LE(20, 4);
        cdHdr.writeUInt16LE(20, 6);
        cdHdr.writeUInt16LE(0x0800, 8); // UTF-8 flag
        cdHdr.writeUInt16LE(method, 10);
        cdHdr.writeUInt16LE(dosTime, 12);
        cdHdr.writeUInt16LE(dosDate, 14);
        cdHdr.writeUInt32LE(crc, 16);
        cdHdr.writeUInt32LE(compBuf.length, 20);
        cdHdr.writeUInt32LE(rawBuf.length, 24);
        cdHdr.writeUInt16LE(nameBuf.length, 28);
        cdHdr.writeUInt16LE(0, 30);
        cdHdr.writeUInt16LE(0, 32);
        cdHdr.writeUInt16LE(0, 34);
        cdHdr.writeUInt16LE(0, 36);
        cdHdr.writeUInt32LE(0, 38);
        cdHdr.writeUInt32LE(offset, 42);

        centralParts.push(cdHdr, nameBuf);
        offset += localHdr.length + nameBuf.length + compBuf.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralDir, eocd]);
}

module.exports = { createZipBuffer };
