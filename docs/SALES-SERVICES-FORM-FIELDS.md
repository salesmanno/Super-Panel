# Nettvarer og timebestillinger: produktdata og skjemafelt

## Produktadministrasjon er adskilt fra betaling

Nettvarer (`online`) og kombinert kiosk/nett (`both`) kan opprettes og redigeres uten betalingsoppsett. Det gjelder også uten Vipps og uavhengig av testmodus. Betalingsvalideringen ved en faktisk betaling er ikke fjernet. Kundesiden må ikke behandle et publisert produkt som bevis på at betaling er tilgjengelig.

## Feltdefinisjoner

Begge modulene bruker eksisterende `dynamic_form_fields`, ikke nye tabeller:

| Tilbud | `entity_type` | `entity_id` |
| --- | --- | --- |
| Salgsvare | `sales_product` | `sales_products.id` |
| Timebestillingstjeneste | `reservation_service` | `reservation_services.id` |

Avgrens alltid lesing med **company_id + entity_type + entity_id**. Ikke bruk `output_products.id` som feltets entity_id.

Opprettelsesveiviserne for Sales og Services inneholder **ikke** skjemafeltsteg og sender ikke `values.form_fields`. Opprett først tilbudet; administrer deretter feltene via **Skjemafelt** på valgt tilbud. Feltredigering bruker `get_entity_form_fields.php` og `save_entity_form_fields.php`, med CSRF og `expected_revision`. API-støtten for atomisk opprettelse med felt finnes fortsatt for kompatibilitet, men brukes ikke av veiviseren.

Kundesiden må lese egne felter med disse nøklene, sortere på `sort_order`, respektere `is_visible`/`is_required`, og validere innsendte svar mot feltdefinisjonene på serveren. `__configured` er en intern, skjult markør og skal aldri presenteres som et kundespørsmål. Feltdefinisjoner er ikke innsendte kundesvar. Denne endringen flytter eller sletter ikke historiske svar.

## Ansatte på timebestillinger

Opprettelse og redigering synkroniserer både `reservation_services.assigned_staff_ids` og de aktive radene i `staff_services`. Primæransatt bruker den eksisterende kolonnen `worker_primary`. Bare aktive ansatte i samme bedrift kan velges. Varighet, kapasitet, åpningstid, pauser, maks antall daglige bestillinger og valgte betalingsmetoder lagres og leses tilbake i redigeringen.

Ingen ny migrering kreves med dagens tabeller og kolonner. Dette dokumentet beskriver lagringskontrakten; endringene installerer ikke automatisk kode i et separat kundesideprosjekt.

## Innsendte svar på timebestilling – nødvendig kundesidekobling

Eksisterende `service_bookings.form_answers_json` lagrer **svarene**, ikke feltdefinisjonene. Den interne bestillingsruten `api/process_service_sale.php` tar nå imot `form_answers` (og `form_data` som alias), med `field_name` som nøkkel:

```json
{"form_answers":{"kvadratmeter":"120"}}
```

Kontaktfeltene bruker kundedataene i bestillingen; øvrige synlige, obligatoriske felter må også fylles ut. Et felt kan ha maskinnavnet `custom_1` og etiketten «Kvadratmeter»: send da `custom_1`, ikke etiketten. Ukjente/skjulte felter og ugyldige feltverdier avvises. Feltet er opplysning på bestillingen, **ikke automatisk prismultiplikator**.

Kundesideprosjektets bestillingskontroller må gjøre samme arbeid i sin **eksisterende autentiserings-/bestillingsflyt**, ikke sende kunden til en intern adminrute:

1. Last firmaets tjeneste og synlige felt fra `dynamic_form_fields` (`reservation_service` + tjenestens ID).
2. Render riktig type og påkrevd-status, og send svarene med feltenes stabile `field_name`.
3. Valider på serveren med `validateEntityFormValues`, aldri bare i nettleseren.
4. Lag JSON med `bookingFormAnswersJson($db, $companyId, $serviceId, $submitted)`, fra `includes/booking_form_answers.php`. Kopier også avhengighetene dersom funksjonen tas over til kundesideprosjektet, eller implementer samme kontrakt.
5. Skriv JSON til `service_bookings.form_answers_json` **i samme transaksjon som bestillingen**. Bevar kundesidens tilgangs-, tilgjengelighets- og betalingskontroller.

Lagret format med etikettøyeblikksbilde:

```json
{"version":1,"values":{"kvadratmeter":"120"},"fields":[{"field_name":"kvadratmeter","field_label":"Kvadratmeter","field_type":"number"}]}
```

Timeoversikt, kommende bestillinger og neste bestilling returnerer nå `form_answers` med `field_name`, `label`, `value`, `display_value` og `field_type`. Eksempel: «Kvadratmeter: 120». Etiketten består når et felt senere omdøpes, skjules eller fjernes. Eldre JSON med bare nøkkel/verdi leses også; etiketten hentes da fra tilgjengelig feltdefinisjon, ellers brukes nøkkelen. Ingen historiske svar omskrives.

Sales beholder `sales_cart_items.form_data` → `sales_orders_items.form_data`. Svarene valideres som før ved innlegging og utsjekk; adminens kurv, ordrehistorikk og e-postkvittering får lesbare etiketter. Sales-etiketter uten øyeblikksbilde bruker den gjeldende definisjonen, ellers feltnøkkelen. Kundesidens nettbestilling må bevare samme svar per varelinje, ikke bare på ordren eller kunden.

**Viktig:** Felter som kundesiden ikke sender eller lagrer, kan ikke gjenskapes av adminvisningen. Denne koblingen må også innføres i det separate kundesideprosjektet for at kundens timebestilling skal vise nye svar her.
