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

Opprettelsesveiviserne sender `values.form_fields`. Produktet/tjenesten, feltene og tilknytningene lagres i samme transaksjon. Separat feltredigering bruker `get_entity_form_fields.php` og `save_entity_form_fields.php`, med CSRF og `expected_revision`.

Kundesiden må lese egne felter med disse nøklene, sortere på `sort_order`, respektere `is_visible`/`is_required`, og validere innsendte svar mot feltdefinisjonene på serveren. `__configured` er en intern, skjult markør og skal aldri presenteres som et kundespørsmål. Feltdefinisjoner er ikke innsendte kundesvar. Denne endringen flytter eller sletter ikke historiske svar.

## Ansatte på timebestillinger

Opprettelse og redigering synkroniserer både `reservation_services.assigned_staff_ids` og de aktive radene i `staff_services`. Primæransatt bruker den eksisterende kolonnen `worker_primary`. Bare aktive ansatte i samme bedrift kan velges. Varighet, kapasitet, åpningstid, pauser, maks antall daglige bestillinger og valgte betalingsmetoder lagres og leses tilbake i redigeringen.

Ingen ny migrering kreves med dagens tabeller og kolonner. Dette dokumentet beskriver lagringskontrakten; endringene installerer ikke automatisk kode i et separat kundesideprosjekt.
