<?php
declare(strict_types=1);

/** Only plain customer-facing text, contact, address, and SEO values; never SQL identifiers from input. */
function previewContentValues(array $input): array
{
    $kind = $input['kind'] ?? '';
    $limits = match ($kind) {
        'about' => ['about_us'=>60000],
        'address' => ['address_street'=>255,'address_zip'=>20,'address_city'=>100,'address_country'=>100],
        'company_contact' => [
            'contact_email'=>255,'contact_phone'=>50,'website'=>255,
            'address_street'=>255,'address_zip'=>20,'address_city'=>100,'address_state'=>100,'address_country'=>100,
        ],
        'company_seo' => [
            'seo_title'=>255,'seo_description'=>1000,'site_title'=>255,
            'site_description'=>1000,'seo_keywords'=>500,'canonical_url'=>500,
        ],
        default => throw new InvalidArgumentException('Ugyldig innholdstype.'),
    };
    $values = $input['values'] ?? null;
    if (!is_array($values)) throw new InvalidArgumentException('Mangler feltverdier.');
    $result = [];
    foreach ($limits as $field=>$limit) {
        if (!array_key_exists($field,$values) || !is_string($values[$field]) || mb_strlen($values[$field]) > $limit) {
            throw new InvalidArgumentException('Et felt mangler eller inneholder for mye tekst.');
        }
        $val = $kind === 'about' ? $values[$field] : trim($values[$field]);
        if ($field === 'contact_email' && $val !== '' && !filter_var($val, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException('Oppgi en gyldig kontakt-e-postadresse.');
        }
        if ($field === 'canonical_url' && $val !== '' && !preg_match('#^https?://#i', $val)) {
            throw new InvalidArgumentException('Kanonisk URL må starte med http:// eller https://.');
        }
        $result[$field] = $val;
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
    if ($kind === 'company_contact' && array_key_exists('contact_address', $values)) {
        if (!is_string($values['contact_address']) || mb_strlen($values['contact_address']) > 2000) {
            throw new InvalidArgumentException('Besøksadressen inneholder ugyldig eller for mye tekst.');
        }
        $result['contact_address'] = trim($values['contact_address']);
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
    $values['contact_email'] = $company['contact_email'] ?? '';
    $values['contact_phone'] = $company['contact_phone'] ?? '';
    $values['website'] = $company['website'] ?? '';
    $values['contact_address'] = $general['contact_address'] ?? '';
    foreach (['seo_title','seo_description','site_title','site_description','seo_keywords','canonical_url'] as $seoField) {
        $values[$seoField] = (string)($general[$seoField] ?? '');
    }
    return ['values'=>$values,'sources'=>[
        'about'=>$websiteAbout ? 'website' : 'company',
        'address'=>$websiteAddress ? 'website' : 'company',
        'has_website_general'=>$general !== null,
    ]];
}
