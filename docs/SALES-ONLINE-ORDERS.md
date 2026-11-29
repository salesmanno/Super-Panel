# Nettordrer i Salgsordre

## Hva administrasjonen gjør

Sales → **Salgsordre** samler nettbestillinger (`sales_orders.channel='online'`)
og eksisterende kassesalg. Filtrene **Alle**, **Nett**, **Kasse** endrer bare utvalget.
Ubetalte nettordrer får rød bakgrunn og en lesbar betalingsstatus.

Hele raden kan åpnes med trykk, Enter eller mellomrom. Nettordremodalen viser
kundens kontakt-/leveringsopplysninger, kunde-ID når tilgjengelig, varelinjer,
innsendte skjemafeltsvar, notater, ordresum, betalingsstatus og forsendelse.
Kassesalg bruker fortsatt den eksisterende kvitteringsflyten.

**Merk som sendt** lagrer tidspunkt, ansvarlig administrator og eventuelt
sporingsnummer. Sporingsnummer kan endres eller fjernes senere. Det er ingen
automatisk e-post eller transportørbestilling i denne leveransen.
Forsendelse endrer aldri betalingsstatus, lager eller betalingsleverandør.
Også ubetalte ordre kan registreres sendt manuelt, med tydelig betalingsadvarsel;
de forblir røde og ubetalte. Dette registrerer bare administratorens opplysning,
det bestiller ikke faktisk transport. Kansellerte og refunderte ordre kan ikke
merkes sendt.

## Database og innføring

Kjør **`sql/sales_online_orders.sql` i samme database som `sales_orders`**.
Dette oppretter bare `sales_online_order_details`. Eksisterende ordre,
betalinger og kundedata blir ikke endret. Scriptet kan kjøres flere ganger.
Applikasjonen kjører aldri DDL automatisk.

Tabellen inneholder:

- `order_id`, `company_id`: kobling til den tenant-avgrensede nettordren.
- `customer_snapshot`: kundedata ved bestilling, inkludert leveringsadresse.
- `customer_source`: `snapshot` ved nytt kjøp; `profile`/`guest` når en eldre
  ordre uten kjøpsøyeblikksbilde får sitt første forsendelsesnotat.
- `form_snapshots`: innsendte feltsvar med lesbare feltetiketter per varelinje-ID.
- `request_hash`: gjenkjennelse av identisk checkout, ikke en betalingssignatur.
- `fulfillment_status`: `new` eller `shipped`.
- `tracking_number`, `shipped_at`, `shipped_by`, `shipped_by_name`: forsendelsen.
- `revision`, `created_at`, `updated_at`: samtidighetsvern og sporbarhet.

Rå feltsvar ligger fortsatt i **`sales_orders_items.form_data`**.
Det brukes ikke et oppdiktet eller separat kunderegister for nettordre.
Kunde-/feltsnapshot hindrer at en senere profil- eller feltendring omskriver
bestillingen.

Uten tabellen fungerer den eksisterende salgslisten og kassekvitteringene.
Eksisterende nettordrer kan åpnes, men forsendelse er deaktivert med beskjed
om manglende oppsett. Eldre nettordrer viser den nåværende kundeprofilen eller
tilgjengelige gjestedata; vi hevder ikke at dette er historiske kjøpsdata.

## Viktig: kundesiden er et annet prosjekt

Endringene her oppdaterer ikke automatisk checkout på `{subdomain}.salesman.no`.
Denne administrasjonen leser den felles databasens nettordrer; kundesiden må
skrive dem og ta vare på kjøpsopplysningene. Ingen offentlig HTTP-endpoint
som lar nettleseren melde seg «betalt» er lagt til.

Velg **én** lagringsvei. Ikke registrer samme kjøp eller trekk lager to ganger.

### A. Kundesiden skriver allerede ordre

Behold kundesidens eksisterende transaksjonelle checkout og betalingskobling.
Sørg for:

1. `sales_orders`: riktig `company_id`, `channel='online'`, kunde-/gjestekobling,
   `fulfillment_type`, unikt ordrenummer, stabil checkoutreferanse, beløp og valuta.
2. `sales_orders_items`: én historisk varelinje per kjøpt linje, inkludert
   validerte `form_data`, pris, MVA og antall.
3. `unified_ledger`: én rad per varelinje med samme `company_id` og `order_id`,
   `module_source='sales'`, korrekt linjebeløp og faktisk betalingsstatus.
4. Legg til `sales_online_order_details` **i samme transaksjon**. Bruk
   kundens faktiske opplysninger fra kjøpet og validerte feltsvar. Formen er:

```php
$insert = $db->prepare(
    'INSERT INTO sales_online_order_details
     (order_id, company_id, customer_snapshot, form_snapshots)
     VALUES (?, ?, ?, ?)'
);
$insert->execute([
    $orderId, // ID fra den nettopp lagrede ordren, ikke en ny ordre.
    $companyId, // Avklart på server fra kundesidens tenant.
    json_encode($customerSnapshot, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE),
    json_encode($answersByOrderItemId, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE),
]);
```

`customerSnapshot` har `id` (eller null), `first_name`, `last_name`, `name`,
`email`, `phone`, `company_name`, `address_street`, `address_zip`,
`address_city`, `address_country`.

`answersByOrderItemId` er et objekt med **varelinje-ID som nøkkel**, ikke
produkt-ID. Hver verdi er en liste med
`{field_name, label, field_type, value, display_value}`.
Bygg denne fra definisjonene som faktisk ble brukt ved kjøpet:
`submittedFormAnswerRows($definitions, $validatedValues)`.
Ikke ta imot et klientoppgitt feltnavn som en betrodd etikett.

### B. Kundesiden mangler ordrelagring

`includes/SalesOnlineOrderIntake.php` er en server-side lagringskomponent
for dette. Den må tas inn med sine eksisterende PHP-avhengigheter fra
`includes/` i kundesideprosjektet. Bruk den etter kundesidens egen
tilgangskontroll; den er **ikke** en offentlig API-controller.

```php
require_once __DIR__ . '/includes/SalesOnlineOrderIntake.php';

// Avklar begge på server. Ikke bruk company_id/customer_id rett fra POST.
$writer = new SalesOnlineOrderIntake($db, $resolvedCompanyId, $authenticatedCustomerId);
$result = $writer->receive([
    'source_reference' => $persistedCheckoutReference,
    'fulfillment_type' => 'ship', // Også pickup og digital støttes.
    'customer' => $validatedCheckoutCustomer,
    'items' => [
        [
            'product_id' => $selectedProductId,
            'quantity' => 1,
            'form_data' => ['area' => '120'],
        ],
    ],
    'notes' => $checkoutNote,
]);
```

For gjestekjøp er konstruktørens tredje parameter `null`.
`source_reference` må være stabil for samme checkout, 8–90 tegn fra
`A–Z`, `a–z`, `0–9`, `_`, `.`, `:`, `-`. Bruk en servergenerert tilfeldig
checkout-ID, og ikke la en kunde gjenbruke andre kunders checkout.

Komponenten:

- kontrollerer aktiv bedrift og Sales-modul;
- krever at varen er aktiv, synlig på nett, offentlig i tjenestekatalogen og
  har NOK-valuta; medlemsbegrensede varer avvises i denne standardflyten;
- henter priser, rabatt, MVA og felter på server og validerer svarene;
- reserverer lager og lagrer ordre, linjer, ventende betalingsgrunnlag og
  kundens/feltenes kjøpsøyeblikksbilder i én transaksjon;
- beholder samme ordre/lager ved identisk gjentakelse og avviser endret innhold
  med samme referanse;
- returnerer `order_id`, `order_number`, `total_minor`, `payment_status`, `reused`;
- oppretter ordren som ubetalt. Bare reelle nullbeløpsordre er betalingsfrie.

Den starter **ikke Vipps-betaling**. Nettstedets eksisterende betalingsflyt
må kobles til returnert ordre. Lager som er reservert for en ubetalt ordre
frigjøres ikke automatisk av denne komponenten. Kundesidens avbrudds-/utløpsflyt
må frigjøre dette én gang under tilsvarende ordre-/bedriftslås.

## Bekreftet betaling

En nettleserredirect, `paid=true`, en skjermdump eller en klientoppgitt sum er
aldri betalingsbevis. Kundesidens **verifiserte** betalingscallback må kontrollere
leverandørkonto/bedrift, betalingsreferanse, beløp og valuta mot den lagrede
ordren og hente/bekrefte faktisk gjennomført betaling hos leverandøren.
Deretter oppdateres ordren til `paid` og dens matchende ledgerlinjer til
`payment_status='completed'`, `status='active'`, `transaction_type='income'`
og faktisk betalingsmetode, atomisk og idempotent.

Autorisasjon uten gjennomført betaling er ikke «Betalt». Delvis betalte,
motstridende, inaktive eller beløpsmessig uavstemte ledgerlinjer skal vises
ubetalte/uavstemte, også om ordren er registrert sendt. Kasse-/Vipps-avstemmingen og den eksisterende cron-jobben
er ikke gjort om til en generell nettbetalingscallback.

## Administrasjons-API

- `GET /api/sales.php?action=orders`: tenant-avgrenset ordreliste.
- `GET /api/sales.php?action=order&order_id=...`: detaljert nettordre eller
  uendret kassekvittering.
- `POST /api/sales.php?action=online_order_ship`:
  `{order_id, expected_revision, tracking_number, csrf_token}`.

Alle krever eksisterende innloggings- og Sales-modultilgang. Skriving krever
CSRF. Sporingsnummer er valgfritt, maksimalt 100 tegn og ikke en sporings-URL.
Revisjonskonflikt gir 409. Brukeren kan hente siste ordre uten å miste
innskrevet sporingsnummer. Identisk repetert forsendelsesbekreftelse er trygg.

## Verifisering

```sh
CATALOG_AUTHORING_ONLY=1 bash tests/rental_unavailable_mysql_isolated_test.sh --sales --backend-only
node tests/sales_online_orders_browser_test.js
node tests/sales_product_gallery_browser_test.js
```

Browser-fixturene bruker ekte modulkode og ekte preview-modal, men syntetiske
ordre. Node 22 brukes i dette miljøet for Chromium-verktøyets WebSocket-støtte.
Ingen reelle kundekjøp, forsendelser eller betalinger utføres av testene.
