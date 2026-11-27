# Om oss, besøksadresse og ansatte i ekte preview

Kundesiden velger et objekt gjennom den eksisterende postMessage-kanalen. Den gir ingen autorisasjon og sender ingen feltverdier:

```js
parent.postMessage({
  scope: 'salesman-exp-preview',
  version: 1,
  channel: activePreviewChannel,
  type: 'select',
  objectType: 'company_address',
  id: companyId,
  path: location.pathname + location.search + location.hash,
  page: 'about'
}, trustedPortalOrigin);
```

Bruk eksisterende validerte kanal, firma-ID og betrodde portal-origin. Ikke hardkod gjeldende previewadresse.

| objectType | id | Portalvindu |
| --- | --- | --- |
| `about` | Aktiv bedrifts ID | Om oss-tekst fra faktisk brukt kilde |
| `company_address` | Aktiv bedrifts ID | Firmaadresse og eventuell egen besøksadresse |
| `staff` | Ansattens ID | Opplysninger om valgt ansatt |

Eksisterende bro støtter også `data-exp-type` / `data-exp-id` på elementene. Navigasjon til Om oss bruker samme `navigate`-melding som Hjem og Tjenester, med `page: 'about'` og kundesidens egen navigasjonslenke.

## Autorisasjon

Portalen kontrollerer eksakt `event.origin`, aktiv rammes `contentWindow`, scope, versjon og kanal før valget behandles. Deretter henter den ferske data gjennom sitt eget autentiserte API. Firma-ID må samsvare med aktiv bedrift. Ansatt-ID slås opp med aktiv bedrifts ID; bare aktive bedriftsansvarlige med ansattilgang får opplysningene.

Tekst og adresse krever aktiv bedriftsansvarlig eller delegert nettsidetilgang. Lagring krever også CSRF. Den viste ansattmodalen er skrivebeskyttet, tilsvarende portalens eksisterende ansattoversikt; den oppretter ikke ny personaladministrasjon eller gir ekstra rettigheter.

## Datakilder og lagring

- **Om oss:** ikke-tom `tenant_website_config.about_us_content` har prioritet. Ellers brukes `tenant_companies.about_us`. Portalen lagrer bare i brukt kilde. Tømmes en egen nettsidetekst, kommer eksisterende firmatekst frem igjen. Hvis kilden ble endret mens vinduet var åpent, avvises lagring med beskjed om å åpne på nytt.
- **Kart:** ikke-tom `tenant_website_general.contact_address` overstyrer firmaadressen. Vinduet viser dette tydelig. Firmaadressen inkluderer `address_street`, `address_zip`, `address_city`, `address_state`, `address_country`. Oppdatering av firmaadressen sletter ikke besøksadressen. Bare eksplisitt tømming av besøksadressefeltet fjerner overstyringen. Mangler nettsideinnstillingsraden, må den opprettes gjennom vanlig websideoppsett før en egen besøksadresse kan legges inn.
- **Ansatte:** utvalgte kontakt-/stillingsfelt fra `tenant_staff`, avgrenset til aktiv bedrift. Ingen personaldata brukes direkte fra meldingen.

Ingen nye tabeller eller kolonner kreves. Ingen kundeside-API-er opprettes.

Lagring sender `X-Portal-Changed: 1` bare etter faktisk commit med endringer. Portalens eksisterende oppfriskning sender så `reload` til aktiv ramme med riktig kanal og origin. Det er kundesidens nåværende sti, query, hash og scroll som beholdes. Avbrutt, uendret eller mislykket lagring skal ikke laste rammen på nytt.
