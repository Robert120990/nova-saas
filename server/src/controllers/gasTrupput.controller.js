const pool = require('../config/db');

function extractDayMonth(dateInput) {
    const str = dateInput instanceof Date ? dateInput.toISOString().slice(0, 10) : String(dateInput || '').slice(0, 10);
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return { month: parseInt(match[2], 10), day: parseInt(match[3], 10) };
    const d = new Date(dateInput);
    return { month: d.getMonth() + 1, day: d.getDate() };
}

function generateNumero(day, month, correlative) {
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    const ccc = String(correlative).padStart(3, '0');
    return dd + mm + ccc;
}

function createHttpError(message, statusCode) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

exports.getTrupput = async (req, res) => {
    try {
        const { search, page = 1, limit = 15 } = req.query;
        const offset = (page - 1) * limit;
        const branchId = req.user?.branch_id || null;

        let where = 'WHERE t.company_id = ?';
        const params = [req.company_id];

        if (branchId) {
            where += ' AND t.branch_id = ?';
            params.push(branchId);
        }

        if (search) {
            where += ' AND (t.numero LIKE ? OR t.cliente_nombre LIKE ?)';
            const s = `%${search}%`;
            params.push(s, s);
        }

        const countQuery = `SELECT COUNT(*) as total FROM gas_station_trupput t ${where}`;
        const [countResult] = await pool.query(countQuery, params);
        const total = countResult[0].total;

        const query = `
            SELECT t.*, c.nrc, c.nit, c.nombre AS customer_nombre
            FROM gas_station_trupput t
            LEFT JOIN customers c ON t.cliente_id = c.id
            ${where}
            ORDER BY t.created_at DESC
            LIMIT ? OFFSET ?
        `;
        params.push(parseInt(limit), parseInt(offset));

        const [rows] = await pool.query(query, params);
        res.json({ data: rows, total, page: parseInt(page), totalPages: Math.ceil(total / limit) });
    } catch (error) {
        console.error('Error getTrupput:', error);
        res.status(500).json({ message: 'Error al obtener clientes Trupput' });
    }
};

exports.getAvailableTrupputByClient = async (req, res) => {
    try {
        const { cliente_id } = req.params;
        const branchId = req.query.branch_id || req.branch_id || req.user?.branch_id || null;
        const branchClause = branchId ? ' AND (branch_id = ? OR branch_id IS NULL)' : '';
        const params = branchId ? [req.company_id, cliente_id, branchId] : [req.company_id, cliente_id];
        const [rows] = await pool.query(`
            SELECT COALESCE(SUM(galones_disponibles), 0) as total_galones FROM gas_station_trupput
            WHERE company_id = ? AND cliente_id = ? AND galones_disponibles > 0${branchClause}
        `, params);
        res.json({ total_galones: parseFloat(rows[0].total_galones) });
    } catch (error) {
        console.error('Error getAvailableTrupputByClient:', error);
        res.status(500).json({ message: 'Error al obtener galones disponibles' });
    }
};

exports.createTrupput = async (req, res) => {
    try {
        const { cliente_id, cliente_nombre, galones, precio, notas, fecha } = req.body;
        if (!cliente_id || !galones || galones <= 0) {
            return res.status(400).json({ message: 'Cliente y galones son obligatorios' });
        }

        const branchId = req.branch_id || req.user?.branch_id || req.body?.branch_id || null;
        if (!branchId) {
            return res.status(400).json({ message: 'Debe tener una sucursal activa seleccionada para registrar Trupput' });
        }

        const galonesNum = Math.round((parseFloat(galones) || 0) * 100000) / 100000;
        const precioNum = parseFloat(precio) || 0;
        const monto = Number((galonesNum * precioNum).toFixed(2));

        const trupputDate = fecha || new Date().toISOString().slice(0, 10);
        const { day, month } = extractDayMonth(trupputDate);

        const [lastTrupput] = await pool.query(
            `SELECT numero FROM gas_station_trupput WHERE company_id = ? AND fecha = ? ORDER BY id DESC LIMIT 1`,
            [req.company_id, trupputDate]
        );

        let correlative = 1;
        if (lastTrupput.length > 0) {
            const lastNum = parseInt(lastTrupput[0].numero.slice(-3), 10);
            correlative = lastNum + 1;
        }

        const numero = generateNumero(day, month, correlative);

        const [result] = await pool.query(
            `INSERT INTO gas_station_trupput (company_id, branch_id, numero, fecha, cliente_id, cliente_nombre, galones, precio, monto, galones_disponibles, notas)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.company_id, branchId, numero, trupputDate, cliente_id, cliente_nombre || '', galonesNum, precioNum, monto, galonesNum, notas || '']
        );

        await pool.query(
            `UPDATE customers SET es_trupput = TRUE WHERE id = ?`,
            [cliente_id]
        );

        const [created] = await pool.query(
            `SELECT t.*, c.nrc, c.nit, c.nombre AS customer_nombre FROM gas_station_trupput t LEFT JOIN customers c ON t.cliente_id = c.id WHERE t.id = ?`,
            [result.insertId]
        );

        res.status(201).json(created[0]);
    } catch (error) {
        console.error('Error createTrupput:', error);
        res.status(500).json({ message: 'Error al crear cliente Trupput' });
    }
};

exports.updateTrupput = async (req, res) => {
    try {
        const { id } = req.params;
        const { cliente_id, cliente_nombre, galones, precio, notas, fecha } = req.body;
        if (!cliente_id || !galones || galones <= 0) {
            return res.status(400).json({ message: 'Cliente y galones son obligatorios' });
        }

        const reqBranchId = req.branch_id || req.user?.branch_id || null;
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [existing] = await connection.query(
                `SELECT * FROM gas_station_trupput WHERE id = ? AND company_id = ? FOR UPDATE`,
                [id, req.company_id]
            );
            if (existing.length === 0) throw createHttpError('Cliente Trupput no encontrado', 404);

            const trupput = existing[0];
            if (reqBranchId && trupput.branch_id && Number(trupput.branch_id) !== Number(reqBranchId)) {
                throw createHttpError('Cliente Trupput no encontrado', 404);
            }

            const usedGalones = Math.round((parseFloat(trupput.galones) - parseFloat(trupput.galones_disponibles)) * 100000) / 100000;
            if (usedGalones > 0.00001 && Number(cliente_id) !== Number(trupput.cliente_id)) {
                throw createHttpError('No se puede cambiar el cliente porque este registro Trupput ya tiene despachos registrados en cierres', 400);
            }

            const newGalones = Math.round((parseFloat(galones) || 0) * 100000) / 100000;
            if (newGalones < usedGalones) {
                throw createHttpError(`El nuevo galonaje no puede ser menor a ${usedGalones.toFixed(4)} ya utilizado`, 400);
            }
            const newDisponibles = Math.round((newGalones - usedGalones) * 100000) / 100000;

            const precioNum = parseFloat(precio) || 0;
            const monto = Number((newGalones * precioNum).toFixed(2));

            const oldDateStr = trupput.fecha instanceof Date ? trupput.fecha.toISOString().slice(0, 10) : String(trupput.fecha || '').slice(0, 10);
            const trupputDate = fecha || oldDateStr;
            const newDateStr = trupputDate instanceof Date ? trupputDate.toISOString().slice(0, 10) : String(trupputDate || '').slice(0, 10);

            let numero = trupput.numero;
            if (!numero || newDateStr !== oldDateStr) {
                const { day, month } = extractDayMonth(newDateStr);
                const [lastTrupput] = await connection.query(
                    `SELECT numero FROM gas_station_trupput WHERE company_id = ? AND fecha = ? AND id != ? ORDER BY id DESC LIMIT 1`,
                    [req.company_id, newDateStr, id]
                );

                let correlative = 1;
                if (lastTrupput.length > 0) {
                    const lastNum = parseInt(lastTrupput[0].numero.slice(-3), 10);
                    correlative = lastNum + 1;
                }
                numero = generateNumero(day, month, correlative);
            }

            await connection.query(
                `UPDATE gas_station_trupput SET numero = ?, fecha = ?, cliente_id = ?, cliente_nombre = ?, galones = ?, precio = ?, monto = ?, galones_disponibles = ?, notas = ? WHERE id = ?`,
                [numero, newDateStr, cliente_id, cliente_nombre || '', newGalones, precioNum, monto, newDisponibles, notas || '', id]
            );

            await connection.commit();
        } catch (txErr) {
            await connection.rollback();
            throw txErr;
        } finally {
            connection.release();
        }

        const [updated] = await pool.query(
            `SELECT t.*, c.nrc, c.nit, c.nombre AS customer_nombre FROM gas_station_trupput t LEFT JOIN customers c ON t.cliente_id = c.id WHERE t.id = ?`,
            [id]
        );

        res.json(updated[0]);
    } catch (error) {
        console.error('Error updateTrupput:', error);
        res.status(error.statusCode || 500).json({ message: error.message || 'Error al actualizar cliente Trupput' });
    }
};

exports.deleteTrupput = async (req, res) => {
    try {
        const { id } = req.params;
        const reqBranchId = req.branch_id || req.user?.branch_id || null;

        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [existing] = await connection.query(
                `SELECT * FROM gas_station_trupput WHERE id = ? AND company_id = ? FOR UPDATE`,
                [id, req.company_id]
            );
            if (existing.length === 0) throw createHttpError('Cliente Trupput no encontrado', 404);
            if (reqBranchId && existing[0].branch_id && Number(existing[0].branch_id) !== Number(reqBranchId)) {
                throw createHttpError('Cliente Trupput no encontrado', 404);
            }

            const usedGalones = Math.round((parseFloat(existing[0].galones) - parseFloat(existing[0].galones_disponibles)) * 100000) / 100000;
            if (usedGalones > 0.00001) {
                throw createHttpError(`No se puede eliminar porque ya se han utilizado ${usedGalones.toFixed(4)} galones en cierres`, 400);
            }

            await connection.query(`DELETE FROM gas_station_trupput WHERE id = ?`, [id]);
            await connection.commit();
        } catch (txErr) {
            await connection.rollback();
            throw txErr;
        } finally {
            connection.release();
        }

        res.json({ message: 'Cliente Trupput eliminado' });
    } catch (error) {
        console.error('Error deleteTrupput:', error);
        res.status(error.statusCode || 500).json({ message: error.message || 'Error al eliminar cliente Trupput' });
    }
};
