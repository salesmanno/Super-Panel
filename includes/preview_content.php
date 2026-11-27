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
    // Older inline clients do not send these fields. Omitted means preserve,
    // not clear an existing state or customer-facing address override.
    if ($kind === 'address') {
        foreach (['address_state'=>100,'contact_address'=>2000] as $field=>$limit) {
            if (!array_key_exists($field,$values)) continue;
            if (!is_string($values[$field]) || mb_strlen($values[$field]) > $limit) {
                throw new InvalidArgumentException('Et adressefelt inneholder ugyldig eller for mye tekst.');
            }
            $result[$field] = trim($values[$field]);
        }
    }
    return $result;
}

/** Effective public sources, matching the customer project's documented priority. */
function previewContentProjection(array $company, ?array $config, ?array $general): array
{
    $websiteAbout = trim((string)($config['about_us_content'] ?? '')) !== '';
    $websiteAddress = trim((string)($general['contact_address'] ?? '')) !== '';
    $values = $company;
    $values['about_us'] = $websiteAbout ? $config['about_us_content'] : ($company['about_us'] ?? '');
    $values['address_state'] = $company['address_state'] ?? '';
    $values['contact_address'] = $general['contact_address'] ?? '';
    return ['values'=>$values,'sources'=>[
        'about'=>$websiteAbout ? 'website' : 'company',
        'address'=>$websiteAddress ? 'website' : 'company',
        'has_website_general'=>$general !== null,
    ]];
}
