# Ekte «Se på» for tjenester og produkter

## Klikkantall inne i nyhetssaken (kun Admin)

Øya starter nå med «Se på». Portalen sender eksisterende
`tenant_announcements.Clicks` som et valgfritt heltall `clicks` på nyhetens
`read`-melding. Dette er et øyeblikksbilde fra innlasting av bedriftsdata;
lesingen skal fortsatt ikke øke telleren.

Oppdater den allerede installerte koblingen med håndteringen i `bridge.js`.
Merk tittelen **inne i kundesidens faktiske nyhetsvindu** med nyhetens ID:

```html
<h2 data-exp-news-title="NYHETENS_ID">Nyhetens tittel</h2>
```

Bruk DOM-binding/escaping for ID-en. Koblingen legger til ` (clicks: X)` med
`textContent`, også når leservinduet opprettes asynkront. Bare den valgte
nyhetens tittel får teksten; null vises som 0 og manglende tall utelates.
Teksten fjernes i Kundevisning/Disable. Ikke lagre teksten i nyhetstittelen,
og ikke hent eller eksponer ekstra statistikk til vanlige besøkende.
Ingen nye tabeller, kolonner eller skriv til telleren er nødvendig.

## Ansvarsdeling

Portalen kontrollerer nye registreringer for valgt tjeneste ved hvert «Se på»-trykk på et kort. Dette er et ferskt oppslag, ikke bare resultatet av siste bakgrunnspolling:

- Nye registreringer: vis modal med listen, behandling og «Jeg er oppdatert».
- Ingen nye registreringer: åpne kundesidens eksisterende, komplette detaljvisning.
- «Se tjenesten» fra registreringslisten åpner samme kundesidevisning uten å kvittere ut registreringer.
- Feil ved aktivitetsoppslaget er ikke det samme som ingen aktivitet. Ikke åpne en reservevisning som skjuler feilen.

Toast er bare tilleggsinformasjon. Det skal ikke erstatte modallisten. Ingen nye databasetabeller eller kundeside-endepunkter trengs for å lese registreringsvarsler.

## Installer oppdatert kobling

Flett inn endringene fra `docs/expwebpreview-customer/bridge.js` i kundesidens installerte preview-kobling. Behold eksisterende integrasjoner, klargjøring, origin-/kanalkontroll, tellingsfritak og skrivevern. Ikke erstatt kundesidens egendefinerte kode blindt.

Den oppdaterte koblingen:

1. Bekrefter `objectRead: true` sammen med eksisterende `ready`.
2. Tar imot `read` for `news`, `events`, `rental`, `membership`, `sales` og `reservations`.
3. Åpner kundesidens egen visning, ikke en HTML-kopi fra portalen.
4. Sender `read-result` med samme `requestId`, `objectType`, `id` og `success`.

Gamle koblinger med bare nyhetslesing støtter ikke dette for produkter og tjenester. Portalen viser da beskjed om å oppdatere koblingen fremfor en ufullstendig produktvisning.

## Produkter/nettvarer — viktig

Produkter er **`sales`** i denne koblingen, ikke `products` eller `product`.

`data-exp-id` skal være produktets **`sales_products.id`**, ikke katalogradens `output_products.id`, ordre-ID eller varenummer. Det samme produktet skal bruke samme ID for grønn markering, aktivitetsoppslag og åpning av produktvisningen.

Merk eksisterende produktkort:

```html
<article data-exp-type="sales" data-exp-id="PRODUKTETS_SALES_PRODUCTS_ID">
  <!-- Behold eksisterende bilder, navn, pris og øvrig innhold. -->
  <button type="button" data-exp-read>Se produktet</button>
</article>
```

**Merk den eksisterende knappen som allerede åpner den komplette produktmodalen med `data-exp-read`.** Eksemplet over er bare markeringen; ikke opprett en tom knapp uten å koble til kundesidens eksisterende klikkbehandler. En eksisterende detaljlenke kan merkes på samme måte.

Ikke sett `data-exp-read` på «Kjøp», «Bestill», betalingsknapper eller en knapp som sender inn data. Preview-koblingen skal bare gjenta lesing.

Produktmodalen skal være kundesidens ordinære modal: eksisterende bildegalleri, beskrivelse, pris, lagerstatus og eventuelle produktvalg/skjemafelter skal komme fra samme kode og data som ellers. Ikke bygg en forenklet expwebpreview-modal.

## Alternativ: kall kundesidens modal direkte

Hvis produktkortet ikke har en passende detaljknapp, eller åpningen må avventes, definer:

```js
window.ExpPreviewReadObject = async ({ type, id, card }) => {
  // Koble type/id til kundesidens EKSISTERENDE detaljkontroller.
  // Åpne og avvent den faktiske visningen her.
  // Returner true først når åpningen har lyktes.
  // Returner false for typer/objekter som ikke kan åpnes.
  return false;
};
```

Dette er kontrakten, ikke en ferdig modalimplementasjon. En installert funksjon tar ansvar for alle tjenestetypene som skal leses. Ikke returner `true` før visningen er åpnet, og ikke bruk en ny klikkhendelse på kortet som erstatning for modalens egen åpnefunksjon.

Uten denne funksjonen bruker koblingen kortets eksplisitte `data-exp-read`-handling. Nyheter beholder sin eksisterende lesekobling.

### Nyheter: behold kundesidens lesing

Nyheter skal fortsatt åpne kundesidens egen nyhetsvisning. Merk gjerne den
eksisterende leseknappen med `data-exp-read`, slik at ikke en annen knapp i
nyhetskortet velges først. Kortet og eventuelle nestede kort med samme nyhets-ID
må ikke fange opp det gjentatte leseklikket som et nytt adminvalg. Referansebroen
unntar derfor samme kombinasjon av `data-exp-type` og `data-exp-id` under replay,
ikke bare nøyaktig samme DOM-element.

Den oppdaterte broen annonserer valgfritt `newsReadResult: true` i `ready` og
sender `read-result` også for nyheter med `requestId`. Da viser portalen en
forklaring dersom åpningen feiler eller ikke besvares. Eldre installerte broer
kan fortsatt bruke `read` for nyheter uten dette feltet og uten kvittering;
produktkoblingen må ikke gjøres til et nytt krav for å lese nyheter.

## Andre tjenester

| Korttype | `data-exp-type` | `data-exp-id` |
|---|---|---|
| Arrangement | `events` | `events_eventdata.id` |
| Utleieobjekt | `rental` | `rental_objects.id` |
| Medlemskapsplan | `membership` | `membership_plans.id` |
| Nettprodukt | `sales` | `sales_products.id` |
| Timebestillingstjeneste | `reservations` | `reservation_services.id` |

Samme `data-exp-read`-merking eller `ExpPreviewReadObject`-funksjon gjelder disse tjenestene. Portalens administrative medlemslister, deltakerlister og ordrebehandling beholdes i modulene; de skal ikke fremstilles som kundesidens «Se på».

## Meldingskontrakt

Eksisterende `scope`, `version`, `channel`, `event.origin` og `event.source` skal fortsatt valideres. Ingen kundeopplysninger sendes til iframe.

Portal → kundeside:

```json
{
  "scope": "salesman-exp-preview",
  "version": 1,
  "channel": "<eksisterende kanal>",
  "type": "read",
  "objectType": "sales",
  "id": "<sales_products.id>",
  "requestId": "<unik forespørsel>"
}
```

Kundeside → portal:

```json
{
  "scope": "salesman-exp-preview",
  "version": 1,
  "channel": "<samme kanal>",
  "type": "read-result",
  "objectType": "sales",
  "id": "<samme sales_products.id>",
  "requestId": "<samme forespørsel>",
  "success": true
}
```

## Kontroller på kundesiden etter innføring

- Produkt med nytt nettkjøp: «Se på» + produkttrykk åpner registreringslisten.
- Produkt uten nye kjøp: samme handling åpner den ordinære produktmodalen.
- «Se tjenesten» åpner produktmodalen uten å kvittere.
- Hele bildegalleriet og eksisterende produktinnhold er med, på mobil og stor skjerm.
- Feil/manglende lesekobling gir forståelig feil, ikke en forenklet portalvisning.
- Kundevisning/Disable fortsetter å bruke kundesidens vanlige navigasjon.
- Visninger teller ikke besøk/klikk og kan ikke opprette kjøp eller andre registreringer, heller ikke med Disable.
- Feil origin, kanal eller requestId kan ikke åpne noe eller bekrefte en forespørsel.
