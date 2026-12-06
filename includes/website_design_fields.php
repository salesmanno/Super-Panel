<?php
declare(strict_types=1);

function websiteFontChoices(): array {
    return [
        'Sans-serif'=>[
            'Inter, sans-serif'=>'Inter','DM Sans, sans-serif'=>'DM Sans',
            'Arial, Helvetica, sans-serif'=>'Arial','Verdana, Geneva, sans-serif'=>'Verdana',
            'Tahoma, Geneva, sans-serif'=>'Tahoma','Trebuchet MS, sans-serif'=>'Trebuchet MS',
            'Segoe UI, Arial, sans-serif'=>'Segoe UI',
            'Helvetica Neue, Helvetica, Arial, sans-serif'=>'Helvetica',
            'system-ui, sans-serif'=>'Systemfont',
        ],
        'Serif'=>[
            'Georgia, serif'=>'Georgia','Times New Roman, Times, serif'=>'Times New Roman',
            'Palatino Linotype, Book Antiqua, Palatino, serif'=>'Palatino',
            'Cambria, Georgia, serif'=>'Cambria',
        ],
        'Monospace'=>[
            'Courier New, Courier, monospace'=>'Courier New',
            'Consolas, Monaco, monospace'=>'Consolas',
            'ui-monospace, monospace'=>'Systemfont monospace',
        ],
    ];
}

/** Additional customer-site columns, not system metadata or retired settings. */
function websiteDesignFields(): array {
    return [
        'header_text_color'=>['label'=>'Tekst i header','type'=>'color'],
        'hero_text_color'=>['label'=>'Tekst i toppsak','type'=>'color'],
        'reservation_form_bg_color'=>['label'=>'Bakgrunn i bestillingsskjema','type'=>'color'],
        'company_header_font_size'=>['label'=>'Størrelse på firmanavn','type'=>'size'],
        'backdrop_image_url'=>['label'=>'Bakgrunnsbilde','type'=>'url'],
        'seo_keywords'=>['label'=>'Søkeord','type'=>'keywords'],
        'canonical_url'=>['label'=>'Kanonisk URL','type'=>'url'],
    ];
}

function websiteDesignNormalize(array $submitted): array {
    $result=[];
    foreach (websiteDesignFields() as $key=>$field) {
        if (!array_key_exists($key,$submitted)) continue;
        $value=$submitted[$key];
        if ($value!==null && !is_string($value)) throw new InvalidArgumentException($field['label'].': ugyldig verdi.');
        $value=trim((string)$value);
        if ($value==='') {
            $result[$key]=null;
            continue;
        }
        $valid=match ($field['type']) {
            'color'=>(bool)preg_match('/^#[0-9a-f]{6}$/iD',$value),
            'size'=>strlen($value)<=10 && (bool)preg_match('/^(?:\d+(?:\.\d+)?)(?:px|rem|em|%|vh|vw)$/iD',$value)
                && (float)$value>0,
            'url'=>mb_strlen($value)<=($key==='canonical_url'?500:2048)
                && filter_var($value,FILTER_VALIDATE_URL)!==false
                && in_array(strtolower((string)parse_url($value,PHP_URL_SCHEME)),['http','https'],true)
                && parse_url($value,PHP_URL_USER)===null && parse_url($value,PHP_URL_PASS)===null,
            'keywords'=>mb_strlen($value)<=2000,
        };
        if (!$valid) throw new InvalidArgumentException($field['label'].': '.match($field['type']) {
            'color'=>'bruk en fargekode som #315C91, eller la feltet stå tomt.',
            'size'=>'bruk en positiv CSS-størrelse, for eksempel 20px eller 1.25rem.',
            'url'=>'bruk en gyldig http- eller https-adresse uten påloggingsdetaljer.',
            default=>'bruk høyst 2000 tegn.',
        });
        $result[$key]=$field['type']==='color'?strtoupper($value):$value;
    }
    return $result;
}
