-- Migración v648: Índice compuesto (company_id, codigo_barra) en products para acelerar búsqueda POS
CREATE INDEX idx_products_company_codigo_barra ON products (company_id, codigo_barra);
