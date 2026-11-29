-- Apply to the same database as sales_orders before receiving online orders.
-- No existing order, payment or customer rows are changed.
CREATE TABLE IF NOT EXISTS sales_online_order_details (
    order_id CHAR(36) NOT NULL,
    company_id CHAR(36) NOT NULL,
    customer_snapshot LONGTEXT NOT NULL,
    customer_source VARCHAR(20) NOT NULL DEFAULT 'snapshot',
    form_snapshots LONGTEXT NOT NULL,
    request_hash CHAR(64) DEFAULT NULL,
    fulfillment_status VARCHAR(20) NOT NULL DEFAULT 'new',
    tracking_number VARCHAR(100) DEFAULT NULL,
    shipped_at DATETIME DEFAULT NULL,
    shipped_by CHAR(36) DEFAULT NULL,
    shipped_by_name VARCHAR(255) DEFAULT NULL,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (order_id),
    KEY sales_online_company_status (company_id, fulfillment_status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
