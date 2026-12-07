<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/entity_form_fields.php';

foreach (['event','membership_plan','rental_object','sales_product','reservation_service'] as $type) {
    $fields=entityFormCreationDefaults($type);
    $names=['first_name','last_name','phone','email',$type==='event'?'street':'street_address',
        $type==='event'?'zip':'postal_code','city','birth_date'];
    if (array_column($fields,'field_name')!==$names
        || array_column($fields,'is_visible')!==array_fill(0,8,1)
        || array_column($fields,'is_required')!==[1,1,0,1,0,0,0,0]
        || array_column($fields,'sort_order')!==range(0,7)
        || array_column($fields,'field_label')!==['Fornavn','Etternavn','Telefon','E-post','Gateadresse','Postnummer','Poststed','Fødselsdato']) {
        throw new RuntimeException("Wrong creation contact defaults: $type");
    }
    $normalized=entityFormNormalize($type,$fields);
    if (array_column($normalized,'field_name')!==$names
        || $normalized[2]['field_type']!=='tel' || $normalized[3]['field_type']!=='email'
        || $normalized[5]['field_type']!=='text' || $normalized[7]['field_type']!=='date') {
        throw new RuntimeException("Contact defaults did not survive normalization: $type");
    }
    // New creations must not share mutable state or reset an existing custom setup.
    $fields[0]['field_label']='Eget navn';
    if (entityFormCreationDefaults($type)[0]['field_label']!=='Fornavn') {
        throw new RuntimeException("Contact default state leaked: $type");
    }
}
echo "PASS: all five wizard contact defaults, canonical names, visibility, order, types and independent state\n";
