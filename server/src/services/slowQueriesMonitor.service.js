const pool = require('../config/db');

const WINDOW_SQL_MAP = {
    '1h': 'AND LAST_SEEN >= DATE_SUB(NOW(), INTERVAL 1 HOUR)',
    '24h': 'AND LAST_SEEN >= DATE_SUB(NOW(), INTERVAL 24 HOUR)',
    '7d': 'AND LAST_SEEN >= DATE_SUB(NOW(), INTERVAL 7 DAY)',
    all: ''
};

const SORT_SQL_MAP = {
    avg_ms: 'AVG_TIMER_WAIT DESC',
    max_ms: 'MAX_TIMER_WAIT DESC',
    total_s: 'SUM_TIMER_WAIT DESC',
    execs: 'COUNT_STAR DESC',
    rows_ex: '(SUM_ROWS_EXAMINED / GREATEST(COUNT_STAR, 1)) DESC'
};

function extractOperation(sqlText) {
    const first = String(sqlText || '').trim().split(/\s+/)[0]?.toUpperCase() || 'OTHER';
    if (['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'COMMIT', 'REPLACE', 'CALL', 'SET'].includes(first)) {
        return first;
    }
    return 'OTHER';
}

function getSeverity(avgMs) {
    if (avgMs >= 1000) return 'critical';
    if (avgMs >= 300) return 'warning';
    return 'ok';
}

async function getSlowQueriesReport({ window = '24h', sortBy = 'avg_ms', limit = 30, search = '' } = {}) {
    const safeWindow = Object.prototype.hasOwnProperty.call(WINDOW_SQL_MAP, window) ? window : '24h';
    const safeSort = Object.prototype.hasOwnProperty.call(SORT_SQL_MAP, sortBy) ? sortBy : 'avg_ms';
    const safeLimit = Math.min(100, Math.max(5, parseInt(limit, 10) || 30));
    const trimmedSearch = typeof search === 'string' ? search.trim() : '';

    const params = [];
    let searchClause = '';
    if (trimmedSearch) {
        searchClause = 'AND DIGEST_TEXT LIKE ?';
        params.push(`%${trimmedSearch}%`);
    }
    params.push(safeLimit);

    const [digestRows, processRows, varRows] = await Promise.all([
        pool.query(`
            SELECT
                DIGEST AS digest,
                DIGEST_TEXT AS sql_text,
                COUNT_STAR AS execs,
                ROUND(SUM_TIMER_WAIT / 1e12, 3) AS total_s,
                ROUND(AVG_TIMER_WAIT / 1e9, 2) AS avg_ms,
                ROUND(MAX_TIMER_WAIT / 1e9, 2) AS max_ms,
                ROUND(MIN_TIMER_WAIT / 1e9, 2) AS min_ms,
                ROUND(SUM_ROWS_EXAMINED / GREATEST(COUNT_STAR, 1), 1) AS avg_rows_examined,
                ROUND(SUM_ROWS_SENT / GREATEST(COUNT_STAR, 1), 1) AS avg_rows_sent,
                SUM_CREATED_TMP_TABLES AS tmp_tables,
                SUM_CREATED_TMP_DISK_TABLES AS tmp_disk_tables,
                SUM_NO_INDEX_USED AS no_index_used,
                SUM_ERRORS AS errors,
                FIRST_SEEN AS first_seen,
                LAST_SEEN AS last_seen
            FROM performance_schema.events_statements_summary_by_digest
            WHERE SCHEMA_NAME = DATABASE()
              AND DIGEST_TEXT IS NOT NULL
              AND DIGEST_TEXT NOT LIKE '%performance_schema%'
              AND DIGEST_TEXT NOT LIKE '%information_schema%'
              AND DIGEST_TEXT NOT LIKE 'SHOW GLOBAL STATUS%'
              AND DIGEST_TEXT NOT LIKE 'SHOW STATUS%'
              AND DIGEST_TEXT NOT LIKE 'SHOW GLOBAL VARIABLES%'
              AND DIGEST_TEXT NOT LIKE 'SHOW VARIABLES%'
              AND DIGEST_TEXT != 'SELECT ?'
              ${WINDOW_SQL_MAP[safeWindow]}
              ${searchClause}
            ORDER BY ${SORT_SQL_MAP[safeSort]}
            LIMIT ?
        `, params),
        pool.query(`
            SELECT
                ID AS id,
                USER AS user,
                HOST AS host,
                DB AS db,
                COMMAND AS command,
                TIME AS time_s,
                STATE AS state,
                INFO AS info
            FROM information_schema.processlist
            WHERE COMMAND != 'Sleep'
              AND ID != CONNECTION_ID()
              AND (INFO IS NULL OR INFO NOT LIKE '%information_schema.processlist%')
            ORDER BY TIME DESC
            LIMIT 25
        `),
        pool.query(`
            SHOW GLOBAL VARIABLES WHERE Variable_name IN ('slow_query_log', 'long_query_time', 'version')
        `)
    ]);

    const rawDigests = digestRows[0] || [];
    const queries = rawDigests.map((row) => {
        const sqlText = String(row.sql_text || '').replace(/\s+/g, ' ').trim();
        const avgMs = parseFloat(row.avg_ms || 0);
        return {
            digest: row.digest,
            operation: extractOperation(sqlText),
            sql_text: sqlText,
            sql_preview: sqlText.length > 180 ? `${sqlText.slice(0, 180)}...` : sqlText,
            execs: Number(row.execs || 0),
            total_s: parseFloat(row.total_s || 0),
            avg_ms: avgMs,
            max_ms: parseFloat(row.max_ms || 0),
            min_ms: parseFloat(row.min_ms || 0),
            avg_rows_examined: parseFloat(row.avg_rows_examined || 0),
            avg_rows_sent: parseFloat(row.avg_rows_sent || 0),
            tmp_tables: Number(row.tmp_tables || 0),
            tmp_disk_tables: Number(row.tmp_disk_tables || 0),
            no_index_used: Number(row.no_index_used || 0),
            errors: Number(row.errors || 0),
            first_seen: row.first_seen,
            last_seen: row.last_seen,
            severity: getSeverity(avgMs)
        };
    });

    const activeQueries = (processRows[0] || []).map((row) => ({
        id: row.id,
        user: row.user,
        host: row.host,
        db: row.db,
        command: row.command,
        time_s: Number(row.time_s || 0),
        state: row.state || '',
        info: row.info ? String(row.info).replace(/\s+/g, ' ').trim() : ''
    }));

    const varMap = {};
    (varRows[0] || []).forEach((v) => {
        varMap[v.Variable_name] = v.Value;
    });

    const summary = {
        total_returned: queries.length,
        critical_count: queries.filter((q) => q.severity === 'critical').length,
        warning_count: queries.filter((q) => q.severity === 'warning').length,
        tmp_disk_count: queries.filter((q) => q.tmp_disk_tables > 0).length,
        active_running_count: activeQueries.length,
        active_slow_count: activeQueries.filter((q) => q.time_s >= 1).length,
        slow_query_log: varMap.slow_query_log || 'OFF',
        long_query_time: parseFloat(varMap.long_query_time || 0),
        mysql_version: varMap.version || 'N/A'
    };

    return {
        window: safeWindow,
        sort_by: safeSort,
        limit: safeLimit,
        search: trimmedSearch,
        summary,
        active_queries: activeQueries,
        queries,
        timestamp: new Date().toISOString()
    };
}

async function resetSlowQueryStats() {
    await pool.query('TRUNCATE TABLE performance_schema.events_statements_summary_by_digest');
    return {
        success: true,
        reset_at: new Date().toISOString()
    };
}

module.exports = {
    getSlowQueriesReport,
    resetSlowQueryStats
};
