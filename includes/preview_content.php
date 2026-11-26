<?php
declare(strict_types=1);

/** Only plain customer-facing text and address values; never SQL identifiers from input. */
function previewContentValues(array $input): array
{
    $kind = $input['kind'] ?? '';
    $limits = match ($kind) {
        'about' => ['about_us'=>60000],
        'address' => ['address_street'=>255,'address_zip'=>20,'address_city'=>100,'address_country'=>100],
        default => throw new InvalidArgumentException('Ugyldig innholdstype.'),
    };
    $values = $input['values'] ?? null;
    if (!is_array($values)) throw new InvalidArgumentException('Mangler feltverdier.');
    $result = [];
    foreach ($limits as $field=>$limit) {
        if (!array_key_exists($field,$values) || !is_string($values[$field]) || mb_strlen($values[$field]) > $limit) {
            throw new InvalidArgumentException('Et felt mangler eller inneholder for mye tekst.');
        }
        $result[$field] = $kind === 'address' ? trim($values[$field]) : $values[$field];
    }
    return $result;
}
