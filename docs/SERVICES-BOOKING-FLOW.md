# Timebestillinger: administrasjon og kundeside

## Database

Kjør `sql/services_booking_flow.sql` én gang på riktig database. Kolonnen
`reservation_services.requires_address` er **TRUE for bedriftsadresse**, FALSE
for arbeid hos kunden. Navnet betyr ikke «vis et påkrevd adressefelt».
Ingen eksisterende skjemasvar eller kundeopplysninger skal slettes.

Før migreringen fungerer lesing med bedriftsadresse som standard. Lagring av det
nye adressevalget avvises med en konkret melding dersom kolonnen mangler.

## Innsending fra kundesiden (eget prosjekt)

1. Les den valgte tjenestens `requires_address`, pris og dynamiske felt fra serveren.
2. Samle inn svar etter `dynamic_form_fields` for `reservation_service`. Behold
   kontaktfeltene og alle egendefinerte felt, som kvadratmeter.
3. Når `requires_address=0`, bruk innsendt gateadresse/postnummer/poststed,
   med kundens eksisterende profil som reserve. Krev fullstendig adresse før
   bestillingen opprettes. Når TRUE, bruk bedriftens adresse; ikke krev
   kundeadresse som arbeidssted.
   Den delte serverhjelperen `serviceBookingRequireCustomerAddress(...)` håndhever
   dette i administrasjonens bestillingsinngang. Bruk samme kontroll i kundesiden.
4. Bruk `bookingFormAnswersJson(...)` i samme transaksjon som INSERT i
   `service_bookings.form_answers_json`, slik at feltetiketter og svar beholdes.
   Ikke send et frihåndsformat som mister etiketter.
5. Gratis: opprett `status='pending', payment_status='pending'`.
   Dette er en forespørsel, ikke en automatisk godkjent time.
6. Betalt tjeneste: opprett ventende inntil betalingsleverandøren har bekreftet
   beløp, bedrift, bestillingsreferanse og betalingsstatus på serveren.
   Sett deretter `payment_status='paid', status='confirmed'` atomisk.
   En redirect, klientverdi, testmodus eller påbegynt betaling er ikke bekreftet betaling.
   Administrasjonen avstemmer også ventende bookinger med lagret betaltstatus.
7. Avslåtte/kansellerte bestillinger skal ikke oppta tid. Ventende og bekreftede
   bestillinger skal fortsatt følge kapasitet og konfliktkontroll.

Dette prosjektet kan ikke endre den separate kundesidens checkout eller webhook.
Administrasjonens salgsinngang oppretter nå gratisbestillinger som ventende.
Eksisterende bekreftede gratisbestillinger endres ikke retroaktivt.

## Godkjenning og avslag

`POST /api/services/respond_booking.php` med `booking_id`, `action` (`approve`
eller `reject`) og `csrf_token` fra timeoversikten. Krever Services-modultilgang
og samme bedrift. Bare ventende gratisbestillinger kan behandles her.
Raden låses under behandlingen. Gjentatt samme handling sender ikke e-post igjen.

Svaret og køleggingen skjer i samme transaksjon. Manglende gyldig kunde-e-post,
aktiv mal eller e-postkonfigurasjon gir synlig feil uten at godkjenningen lagres.
E-posten må ha `email_templates.template_key='services_response'` og `is_active=1`
for bedriften. Eksisterende maltekst overskrives ikke. Kølegging er ikke bekreftet levering.

Tilgjengelige malvariabler (`{{...}}`):
`first_name`, `last_name`, `customer_name`, `customer_email`, `customer_phone`,
`company_name`, `service_name`, `booking_date`, `start_time`, `end_time`,
`status`, `response_status`, `booking_status`, `address`, `map_url`.
Statusvariablene inneholder «Godkjent» eller «Avslått».

Eksempel på emne: `{{service_name}} – {{response_status}}`.
Bruk samme responsmal for begge utfall, ikke en hardkodet godkjenningstekst.

## Adresse og visning

Innsendte svar prioriteres foran kundens nåværende profil, som brukes ved
manglende verdier. Ukjente egendefinerte felter vises med sine lagrede etiketter.
Arbeid hos kunden vises som kundedetaljer med eventuell arbeidsadresse,
ikke som en tjeneste med fast besøkssted. Timeoversikten viser et innebygd Google-kart
når adressen finnes, og en separat lenke for å åpne kartet. Adressen sendes til
Google når det innebygde kartet lastes. Manglende adresse vises tydelig uten et
oppdiktet kart. Adressevalget kan også endres i «Rediger tjeneste»; TRUE lagrer
bedriftsadresse-modus og FALSE kundeadresse-modus i requires_address.
