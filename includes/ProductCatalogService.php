<?php

class ProductCatalogService {
    private $db;
    
    public function __construct($db) {
        $this->db = $db;
    }
    
    /**
     * Get or create a module in system_modules
     * @param string $moduleKey
     * @return string module_id
     */
    private function getOrCreateModule($moduleKey) {
        $stmt = $this->db->prepare("SELECT id FROM system_modules WHERE module_key = ?");
        $stmt->execute([$moduleKey]);
        $moduleId = $stmt->fetchColumn();
        
        if ($moduleId) {
            return $moduleId;
        }
        
        // Module doesn't exist - create it (MySQL only)
        
        // Module metadata
        $moduleMetadata = [
            'events' => ['name' => 'Arrangementer', 'description' => 'Arrangementsmodul', 'icon' => 'calendar-event'],
            'sales' => ['name' => 'Salg', 'description' => 'Salgsmodul', 'icon' => 'cart'],
            'rental' => ['name' => 'Utleie', 'description' => 'Utleiemodul', 'icon' => 'key'],
            'membership' => ['name' => 'Medlemskap', 'description' => 'Medlemskapsmodul', 'icon' => 'people'],
            'reservations' => ['name' => 'Reservasjoner', 'description' => 'Reservasjonssystem', 'icon' => 'calendar-check']
        ];
        
        $meta = $moduleMetadata[$moduleKey] ?? ['name' => ucfirst($moduleKey), 'description' => ucfirst($moduleKey), 'icon' => 'circle'];
        
        // MySQL: Insert with UUID
        $insertStmt = $this->db->prepare("
            INSERT INTO system_modules (id, module_key, name, description, icon, is_active, created_at) 
            VALUES (UUID(), ?, ?, ?, ?, 1, NOW())
        ");
        
        $insertStmt->execute([$moduleKey, $meta['name'], $meta['description'], $meta['icon']]);
        
        // Fetch the newly created module ID
        $stmt->execute([$moduleKey]);
        $moduleId = $stmt->fetchColumn();
        
        if (!$moduleId) {
            throw new Exception("Failed to create module '$moduleKey'");
        }
        
        return $moduleId;
    }
    
    /**
     * Auto-generate output_products entry for any product
     * 
     * @param string $companyId
     * @param string $moduleKey - 'events', 'sales', 'rental', 'membership'
     * @param string $productId - ID from source table
     * @param array $options - is_visible, is_public, is_marketplace_featured
     * @param string $createdBy - tenant_admin_id
     * @return string output_product_id
     */
    public function createProductEntry($companyId, $moduleKey, $productId, $options = [], $createdBy = null) {
        try {
            // Map module_key to product_type (MySQL only)
            $productTypeMap = [
                'events' => 'events',
                'sales' => 'product',
                'product' => 'product',
                'rental' => 'rental',
                'membership' => 'membership',
                'service' => 'service'
            ];
            
            $productType = $productTypeMap[$moduleKey] ?? $moduleKey;
            
            // CHECK: Prevent duplicate entries - if product already exists, return existing ID
            $existingStmt = $this->db->prepare("
                SELECT id FROM output_products 
                WHERE company_id = ? AND product_type = ? AND product_id = ?
                LIMIT 1
            ");
            $existingStmt->execute([$companyId, $productType, $productId]);
            $existingId = $existingStmt->fetchColumn();
            
            if ($existingId) {
                error_log("ProductCatalogService: Product already exists (type=$productType, id=$productId), returning existing entry: $existingId");
                return $existingId;
            }
            
            // Get or create module
            $moduleId = $this->getOrCreateModule($moduleKey);
            
            // Generate output_product_id
            $outputProductId = bin2hex(random_bytes(16));
            
            // Insert into output_products
            // Note: name, description, price are now in source tables only
            // discount_percent is the only price-related field here
            $stmt = $this->db->prepare("
                INSERT INTO output_products (
                    id,
                    company_id,
                    module_id,
                    product_type,
                    product_id,
                    is_visible,
                    is_public,
                    is_marketplace_featured,
                    marketplace_priority,
                    discount_percent,
                    created_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            
            // MySQL requires 1/0 for boolean columns (not PHP true/false)
            $isVisible = isset($options['is_visible']) ? ($options['is_visible'] ? 1 : 0) : 1;
            $isPublic = isset($options['is_public']) ? ($options['is_public'] ? 1 : 0) : 1;
            $isFeatured = isset($options['is_marketplace_featured']) ? ($options['is_marketplace_featured'] ? 1 : 0) : 0;
            
            $stmt->execute([
                $outputProductId,
                $companyId,
                $moduleId,
                $productType,
                $productId,
                $isVisible,
                $isPublic,
                $isFeatured,
                $options['marketplace_priority'] ?? 0,
                $options['discount_percent'] ?? 0,
                $createdBy
            ]);
            
            return $outputProductId;
            
        } catch (Exception $e) {
            error_log("ProductCatalogService error: " . $e->getMessage());
            throw $e;
        }
    }
    
    /**
     * Get all products from output_products catalog
     * Joins with source module tables to get full product details
     */
    public function getAllProducts($companyId, $filters = []) {
        $products = [];
        
        // Get all output_products for this company
        $query = "
            SELECT 
                op.*,
                sm.module_key,
                sm.module_name
            FROM output_products op
            JOIN system_modules sm ON op.module_id = sm.id
            WHERE op.company_id = ?
        ";
        
        $params = [$companyId];
        
        if (isset($filters['is_visible'])) {
            $query .= " AND op.is_visible = ?";
            $params[] = $filters['is_visible'];
        }
        
        if (isset($filters['is_public'])) {
            $query .= " AND op.is_public = ?";
            $params[] = $filters['is_public'];
        }
        
        if (isset($filters['is_marketplace_featured'])) {
            $query .= " AND op.is_marketplace_featured = ?";
            $params[] = $filters['is_marketplace_featured'];
        }
        
        $query .= " ORDER BY op.marketplace_priority DESC, op.created_at DESC";
        
        $stmt = $this->db->prepare($query);
        $stmt->execute($params);
        
        $outputProducts = $stmt->fetchAll(PDO::FETCH_ASSOC);
        
        // Fetch details from source tables and filter out deleted products
        foreach ($outputProducts as $op) {
            $productDetails = $this->getProductDetails($op['product_type'], $op['product_id']);
            
            // Skip products that no longer exist in source table
            if ($productDetails === null) {
                // Log and optionally clean up orphaned output_products entries
                error_log("Orphaned output_product found: {$op['id']} (type: {$op['product_type']}, source_id: {$op['product_id']})");
                continue;
            }
            
            $products[] = array_merge($op, [
                'details' => $productDetails
            ]);
        }
        
        return $products;
    }
    
    /**
     * Get product details from source table
     */
    private function getProductDetails($productType, $productId) {
        try {
            // MySQL only
            switch ($productType) {
                case 'events':
                case 'event': // Legacy support
                    $stmt = $this->db->prepare("SELECT * FROM events_eventdata WHERE id = ? AND is_active = " . 1);
                    break;
                    
                case 'product':
                case 'sales_item': // Legacy support
                    $stmt = $this->db->prepare("SELECT * FROM sales_products WHERE id = ? AND is_active = " . 1);
                    break;
                    
                case 'rental':
                    $stmt = $this->db->prepare("SELECT * FROM rental_objects WHERE id = ? AND is_available = " . 1);
                    break;
                    
                case 'membership':
                    $stmt = $this->db->prepare("SELECT * FROM membership_plans WHERE id = ? AND is_active = " . 1);
                    break;
                    
                case 'service':
                    $stmt = $this->db->prepare("SELECT * FROM reservation_services WHERE id = ?");
                    break;
                    
                default:
                    return null;
            }
            
            $stmt->execute([$productId]);
            return $stmt->fetch(PDO::FETCH_ASSOC);
            
        } catch (Exception $e) {
            error_log("Error fetching product details: " . $e->getMessage());
            return null;
        }
    }
    
    /**
     * Update visibility/marketplace settings
     */
    public function updateProductVisibility($outputProductId, $settings) {
        $show = !empty($settings['is_visible']) || !empty($settings['is_public']);
        $ownsTransaction = $show && !$this->db->inTransaction();
        if ($ownsTransaction) $this->db->beginTransaction();
        try {
        if ($show) {
            require_once __DIR__.'/service_visibility_rules.php';
            $q = $this->db->prepare('SELECT company_id,product_type,product_id FROM output_products WHERE id=?');
            $q->execute([$outputProductId]);
            $target = $q->fetch(PDO::FETCH_ASSOC);
            $module = match ($target['product_type'] ?? '') {
                'events'=>'events', 'product','sales_item'=>'sales', default=>null
            };
            if ($module !== null) {
                $table = $module === 'events' ? 'events_eventdata' : 'sales_products';
                $q = $this->db->prepare("SELECT * FROM {$table} WHERE id=? AND company_id=? FOR UPDATE");
                $q->execute([$target['product_id'],$target['company_id']]);
                $source = $q->fetch(PDO::FETCH_ASSOC);
                if (!$source) throw new OutOfBoundsException('Tjenesten finnes ikke.');
                if (($reason = serviceVisibilityBlockReason($module,$source)) !== null) throw new DomainException($reason);
            }
        }
        $updates = [];
        $params = [];
        
        if (isset($settings['is_visible'])) {
            $updates[] = "is_visible = ?";
            $params[] = $settings['is_visible'];
        }
        
        if (isset($settings['is_public'])) {
            $updates[] = "is_public = ?";
            $params[] = $settings['is_public'];
        }
        
        if (isset($settings['is_marketplace_featured'])) {
            $updates[] = "is_marketplace_featured = ?";
            $params[] = $settings['is_marketplace_featured'];
        }
        
        if (isset($settings['marketplace_priority'])) {
            $updates[] = "marketplace_priority = ?";
            $params[] = $settings['marketplace_priority'];
        }
        
        if (empty($updates)) {
            if ($ownsTransaction) $this->db->commit();
            return false;
        }
        
        $updates[] = "updated_at = CURRENT_TIMESTAMP";
        $params[] = $outputProductId;
        
        $query = "UPDATE output_products SET " . implode(', ', $updates) . " WHERE id = ?";
        
        $stmt = $this->db->prepare($query);
        $result = $stmt->execute($params);
        if ($ownsTransaction) $this->db->commit();
        return $result;
        } catch (Throwable $e) {
            if ($ownsTransaction && $this->db->inTransaction()) $this->db->rollBack();
            throw $e;
        }
    }
    
    /**
     * Soft delete - hide product without removing it
     */
    public function hideProduct($outputProductId) {
        return $this->updateProductVisibility($outputProductId, [
            'is_visible' => false,
            'is_public' => false,
            'is_marketplace_featured' => false
        ]);
    }
    
    /**
     * Sync product data from source tables to output_products
     * Updates name and price fields to match current source data
     * 
     * @param string|null $companyId - If provided, only sync for this company
     * @param string|null $productType - If provided, only sync this product type
     * @return array - Statistics about synced records
     */
    public function syncProductData($companyId = null, $productType = null) {
        $stats = ['updated' => 0, 'errors' => 0];
        
        try {
            // Build query to get output_products
            $query = "SELECT id, product_type, product_id FROM output_products WHERE 1=1";
            $params = [];
            
            if ($companyId) {
                $query .= " AND company_id = ?";
                $params[] = $companyId;
            }
            
            if ($productType) {
                $query .= " AND product_type = ?";
                $params[] = $productType;
            }
            
            $stmt = $this->db->prepare($query);
            $stmt->execute($params);
            $outputProducts = $stmt->fetchAll(PDO::FETCH_ASSOC);
            
            // Sync each product
            foreach ($outputProducts as $op) {
                try {
                    $sourceData = $this->getSourceProductData($op['product_type'], $op['product_id']);
                    
                    if ($sourceData) {
                        // Note: Price is now only stored in source tables, not in output_products
                        // output_products only has: discount_percent for price modifications
                        $updateStmt = $this->db->prepare("
                            UPDATE output_products 
                            SET updated_at = CURRENT_TIMESTAMP
                            WHERE id = ?
                        ");
                        
                        $updateStmt->execute([$op['id']]);
                        
                        $stats['updated']++;
                    }
                } catch (Exception $e) {
                    error_log("Error syncing product {$op['id']}: " . $e->getMessage());
                    $stats['errors']++;
                }
            }
            
        } catch (Exception $e) {
            error_log("ProductCatalogService syncProductData error: " . $e->getMessage());
            throw $e;
        }
        
        return $stats;
    }
    
    /**
     * Get name and price from source product table
     * 
     * @param string $productType
     * @param string $productId
     * @return array|null - ['name' => string, 'price' => float] or null
     */
    private function getSourceProductData($productType, $productId) {
        try {
            switch ($productType) {
                case 'event':
                case 'events':
                    $stmt = $this->db->prepare("
                        SELECT title as name, description, ticket_price as price 
                        FROM events_eventdata 
                        WHERE id = ?
                    ");
                    break;
                    
                case 'product':
                case 'sales_item':
                    // Support both MySQL (sales_products) and PostgreSQL (sales_items)
                    $dbType = getDBType();
                    if ($dbType === 'mysql') {
                        $stmt = $this->db->prepare("
                            SELECT name, selling_price as price 
                            FROM sales_products 
                            WHERE id = ?
                        ");
                    } else {
                        $stmt = $this->db->prepare("
                            SELECT item_name as name, price 
                            FROM sales_items 
                            WHERE id = ?
                        ");
                    }
                    break;
                    
                case 'membership':
                    // Support both MySQL (membership_plans) and PostgreSQL (x_membership_plan)
                    $dbType = getDBType();
                    if ($dbType === 'mysql') {
                        $stmt = $this->db->prepare("
                            SELECT name, price 
                            FROM membership_plans 
                            WHERE id = ?
                        ");
                    } else {
                        $stmt = $this->db->prepare("
                            SELECT plan_name as name, price 
                            FROM x_membership_plan 
                            WHERE plan_id = ?
                        ");
                    }
                    break;
                    
                case 'rental':
                    // Support both MySQL (rental_objects with id) and PostgreSQL (rental_objects with object_id)
                    $dbType = getDBType();
                    if ($dbType === 'mysql') {
                        $stmt = $this->db->prepare("
                            SELECT name, daily_rate as price 
                            FROM rental_objects 
                            WHERE id = ?
                        ");
                    } else {
                        $stmt = $this->db->prepare("
                            SELECT object_name as name, daily_price as price 
                            FROM rental_objects 
                            WHERE object_id = ?
                        ");
                    }
                    break;
                    
                default:
                    return null;
            }
            
            $stmt->execute([$productId]);
            $result = $stmt->fetch(PDO::FETCH_ASSOC);
            
            return $result ?: null;
            
        } catch (Exception $e) {
            error_log("Error fetching source product data: " . $e->getMessage());
            return null;
        }
    }
}
