<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
require_once __DIR__.'/../includes/entity_form_fields.php';
require_once __DIR__.'/../includes/portal_module_access.php';
require_once __DIR__.'/../includes/active_payment_methods.php';
require_once __DIR__.'/../includes/portal_service_payments.php';
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    $method=$_SERVER['REQUEST_METHOD']??'GET';
    if (!in_array($method,['GET','POST'],true)) {
        http_response_code(405); throw new DomainException('Bruk GET eller POST.');
    }
    $input=[];
    if ($method==='POST') {
        $raw=file_get_contents('php://input');
        if (strlen($raw)>200000) throw new InvalidArgumentException('Skjemaet er for stort.');
        $input=json_decode($raw,true,64,JSON_THROW_ON_ERROR);
        if (!is_array($input)) throw new InvalidArgumentException('Ugyldig skjema.');
        entityFormRequireCsrf($input);
    }
    $module=$method==='POST'?($input['module']??''):($_GET['module']??'');
    $routes=['events'=>'create_event.php','membership'=>'create_membership_plan.php',
        'rental'=>'create_rental_object.php','sales'=>'create_sales_product.php',
        'services'=>'create_reservation_service.php','reservations'=>'create_reservation_service.php'];
    if (!is_string($module) || !isset($routes[$module])) throw new DomainException('Ukjent opprettelsesveiviser.');
    require_once __DIR__.'/../config/database.php';
    require_once __DIR__.'/../includes/company_login.php';
    $db=getDBConnection();
    if (!empty($_SESSION['company_auth_version'])) companyLoginRequire($db);
    $company=(string)$_SESSION['company_id'];
    $required=in_array($module,['services','reservations'],true)?'reservations':$module;
    $keys=portalModuleKeys($db,$company);
    if (!in_array($required,$keys,true) && !($required==='reservations' && in_array('reservation',$keys,true))) {
        http_response_code(403); throw new DomainException('Du mangler modultilgang for denne opprettelsen.');
    }
    $methods=array_values(array_filter(activePaymentMethods($db,$company),
        static fn(array $m):bool=>!empty($m['is_configured'])));
    if ($method==='GET') {
        $options=['payment_methods'=>$methods];
        if ($required==='reservations') {
            $q=$db->prepare('SELECT id,first_name,last_name FROM tenant_staff WHERE company_id=? AND is_active=1 ORDER BY first_name,last_name');
            $q->execute([$company]); $options['staff']=$q->fetchAll(PDO::FETCH_ASSOC);
        }
        if ($module==='rental') {
            require_once __DIR__.'/../includes/rental_schemas.php';
            $options['rental_schemas']=getRentalSchemas();
        }
        if (in_array($module,['events','membership','rental','sales','services','reservations'],true)) {
            $type=match($module){'events'=>'event','membership'=>'membership_plan','rental'=>'rental_object','sales'=>'sales_product',default=>'reservation_service'};
            $options['form_fields']=entityFormCreationDefaults($type);
        }
        if ($module==='sales') {
            require_once __DIR__.'/../includes/SalesService.php';
            $service=new SalesService($db,$company,(string)$_SESSION['tenant_admin_id'],
                SalesService::cartOwnerToken($company,(string)$_SESSION['tenant_admin_id']));
            $options['sales']=$service->bootstrap();
        }
        echo json_encode(['success'=>true,'csrf_token'=>entityFormCsrfToken(),'options'=>$options],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
        exit;
    }
    $portalCreationValues=$input['values']??null;
    if (!is_array($portalCreationValues)) throw new InvalidArgumentException('Skjemaverdier mangler.');
    // Identity, ownership and all generated identifiers are server-owned.
    foreach (['id','product_id','company_id','created_by','output_product_id','plan_id','event_id','object_id','service_id'] as $field) {
        unset($portalCreationValues[$field]);
    }
    $portalCreationValues['csrf_token']=$input['csrf_token']??'';
    $type=match($module){'events'=>'event','membership'=>'membership_plan','rental'=>'rental_object','sales'=>'sales_product',default=>'reservation_service'};
    $portalCreationValues['form_fields']??=entityFormCreationDefaults($type);
    if (!is_array($portalCreationValues['form_fields'])) throw new InvalidArgumentException('Ugyldige skjemafelt.');
    if ($module==='events' && ($portalCreationValues['registration_type']??'signup')==='none') {
        $portalCreationValues['form_fields']=[];
    }
    if (in_array($module,['events','membership','rental'],true)) {
        $selected=$portalCreationValues['payment_methods']??[];
        if (!is_array($selected)) throw new InvalidArgumentException('Velg betalingsmetoder fra listen.');
        $selected=portalServicePaymentValidate($selected,array_column($methods,'method_type'),
            $module==='events'?(string)($portalCreationValues['registration_type']??'signup'):'');
        $portalCreationValues['payment_methods']=$selected;
        $portalCreationValues['payment_methods_json']=json_encode($selected,JSON_THROW_ON_ERROR);
    }
    if ($module==='events') {
        // Membership benefits belong to the modifier, never to creation.
        unset($portalCreationValues['membership_pricing'],$portalCreationValues['membership_plans'],
            $portalCreationValues['membership_plan_id']);
        $portalCreationValues['is_member_exclusive']=0;
        $portalCreationValues['memberverification']=0;
    }
    if ($required==='reservations') {
        $ids=$portalCreationValues['assigned_staff']??[];
        if (!is_array($ids) || !$ids || count($ids)>200) throw new InvalidArgumentException('Velg minst én ansatt.');
        $q=$db->prepare('SELECT id FROM tenant_staff WHERE company_id=? AND is_active=1');
        $q->execute([$company]); $valid=array_column($q->fetchAll(PDO::FETCH_ASSOC),'id');
        foreach($ids as $id) if (!is_string($id) || !in_array($id,$valid,true)) {
            throw new DomainException('Velg bare aktive ansatte fra denne bedriften.');
        }
    }
    // Reuse domain transactions, not legacy form HTML or legacy navigation.
    define('PORTAL_CREATION_REQUEST',true);
    ob_start(static function(string $body):string {
        $result=json_decode($body,true);
        if (!is_array($result)) {
            http_response_code(500);
            return json_encode(['success'=>false,'message'=>'Lagringen kunne ikke bekreftes. Kontroller oversikten før nytt forsøk.']);
        }
        if (!empty($result['success'])) {
            header('X-Portal-Changed: 1');
            $result['id']=$result['id']??$result['event_id']??$result['plan_id']??$result['object_id']??$result['service_id']??$result['product']['id']??null;
        } elseif (http_response_code()<400) http_response_code(400);
        return json_encode($result,JSON_UNESCAPED_UNICODE);
    });
    require __DIR__.'/'.$routes[$module];
} catch(Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $expected=$e instanceof DomainException || $e instanceof InvalidArgumentException || $e instanceof JsonException;
    if (http_response_code()<400) http_response_code($expected?400:500);
    if (!$expected) error_log('Portal creation: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Opprettelsen kunne ikke fullføres. Prøv igjen.'],JSON_UNESCAPED_UNICODE);
}
