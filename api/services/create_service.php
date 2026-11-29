<?php
declare(strict_types=1);
// Both creation interfaces use one transaction and the same validation.
$reservationServiceValues=json_decode(file_get_contents('php://input'),true);
require __DIR__.'/../create_reservation_service.php';
