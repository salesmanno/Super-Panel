# Tjenestelisten i preview

Portalen tilbyr **Tjenester** i administrasjonsheaderen for brukere med minst én
tjenestemodul. Listen inneholder også skjulte tjenester, gruppert etter modul,
med nyeste først innen hver gruppe. Kassevarer uten nettkanal er ikke
kundesidetjenester og er derfor ikke med.

I wpreview åpnes også listen ved nytt trykk på Tjenester når fanen allerede er
valgt. Lagring bruker `api/portal_service_catalogue.php` med bedriftens
`output_products.is_visible` og `is_public`. Ved uttrykkelig synliggjøring
aktiveres kilden igjen (`is_active`, samt `for_sale` for medlemsplaner).
Skjuling endrer bare katalogsynligheten og kansellerer ikke bestillinger eller
medlemmer. Det slettes ingen data og trengs ingen nye databasekolonner.

Serveren nekter å synliggjøre utløpte arrangementer og nettvarer med
`sales_products.stock_quantity <= 0`. Arrangementets sluttdato og sluttid
brukes i norsk tid; manglende sluttdato faller tilbake til startdato og
manglende sluttid til slutten av dagen. Utleieobjekter som ikke er
tilgjengelige, kan heller ikke aktiveres fra listen.

## Kundesidekobling for expwebpreview

Oppdater kundesidens installerte kopi av
`docs/expwebpreview-customer/bridge.js`. Administrasjonsheaderens Tjenester-valg
fungerer uavhengig av denne oppdateringen.

Merk kundesidens **eksisterende Tjenester-lenke** med:

```html
<a href="/tjenester" data-exp-service-catalogue>Tjenester</a>
```

Behold nettstedets faktiske URL og ruting, ikke erstatt den med eksempelstien
ovenfor. Med admin aktiv og `data-exp-page="services"` på siden sender et nytt
trykk den eksisterende autentiserte postMessage-koblingen:

```js
{
  scope: 'salesman-exp-preview',
  version: 1,
  channel: /* gjeldende preview-kanal */,
  type: 'service-catalogue'
}
```

Portalen kontrollerer både iframe-kilde, origin, kanal og aktiv adminmodus.
Med deaktivert admin beholdes kundesidens vanlige navigasjon og de eksisterende
tellings- og skrivesperrene. Det trengs ingen ny API-rute på kundesiden.

Etter bekreftet lagring sendes `X-Portal-Changed: 1` og katalogen oppdateres.
Den eksisterende preview-koblingen laster den faktiske kundesiden på nytt på
samme adresse. Kundesidens egne offentlige produktutvalg må også filtrere
utsolgte varer og utløpte arrangementer; portalen kan ikke endre dette separate
prosjektets spørringer.
