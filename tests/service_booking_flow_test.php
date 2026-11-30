<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/service_booking_flow.php';
function bookingAssert(bool $condition,string $message): void {
    if (!$condition) throw new RuntimeException($message);
}
$profile=['first_name'=>'Kunde','address_street'=>'Gammel gate 1','address_zip'=>'0123','address_city'=>'Oslo'];
$booking=['form_answers'=>[
    ['field_name'=>'street_address','value'=>'Ny gate 2'],
    ['field_name'=>'postal_code','value'=>'0456'],
    ['field_name'=>'city','value'=>'Bergen'],
    ['field_name'=>'area','value'=>'120.5'],
]];
$customer=serviceBookingCustomerData($booking,$profile);
bookingAssert($customer['address_street']==='Ny gate 2' && $customer['address_zip']==='0456','Submission wins');
bookingAssert($customer['first_name']==='Kunde','Profile fallback');
$customerAddress=serviceBookingWorkAddress(false,['address_street'=>'Firma 3'],$customer);
bookingAssert($customerAddress['kind']==='customer' && str_contains($customerAddress['address'],'Ny gate 2'),'Customer workplace');
bookingAssert(str_contains($customerAddress['map_url'],'Ny%20gate%202'),'Encoded map address');
bookingAssert(serviceBookingWorkAddress(true,['address_street'=>'Firma 3'],$customer)['address']==='Firma 3','Company workplace');
bookingAssert(serviceBookingWorkAddress(false,[],[])['map_url']===null,'No invented map');
bookingAssert(serviceBookingCanRespond(['price'=>0,'status'=>'pending','payment_status'=>'pending']),'Free pending responds');
foreach ([
    ['price'=>50,'status'=>'pending','payment_status'=>'pending'],
    ['price'=>0,'status'=>'confirmed','payment_status'=>'pending'],
    ['price'=>0,'status'=>'cancelled','payment_status'=>'pending'],
    ['price'=>0,'status'=>'pending','payment_status'=>'paid'],
    ['status'=>'pending','payment_status'=>'pending'],
] as $notEligible) bookingAssert(!serviceBookingCanRespond($notEligible),'Cannot process paid, missing price or already handled');
echo "Service booking address and decision rules passed.\n";
