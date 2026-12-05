# Expwebpreview: header og lasting

## Hva er endret i Super?

- Adminheaderen bruker kundesidens meldte høyde uten den tidligere grensen på 64–150 px. En minste høyde på 44 px beskytter trykkflatene ved svært små kundeheadere.
- Farger, skrifttype og avrunding tar utgangspunkt i bedriftens allerede tilgjengelige nettsideoppsett. Kundesidekoblingen kan nå sende de faktisk beregnede verdiene, slik at responsive avvik også fanges opp.
- Adminheaderen beholder modulrettigheter, åpning via logo/oppoverbevegelse og sammenfolding av arbeidsområdet. Kundesiden flyttes ikke når administrasjonen åpnes.
- Ved expwebpreview-innlogging forhåndshenter ikke den ytre lasteskjermen moduldata en gang til. Den faktiske portalen laster sine egne data. Legacy beholder eksisterende forhåndshenting.
- Førstegangsinnlasting og feil har en full lasteflate. Oppdatering etter lagring har en liten statusvisning mens nettsiden fortsatt er synlig. Kundesiden sperres for interaksjon under oppdateringen, men administrasjonsflaten beholdes.
- Flere endringssignaler før oppdatering samles. Endringer som kommer under pågående oppdatering samles til én ny oppdatering etter bekreftet ferdiglasting.
- Fordeler er fjernet fra Memberships i expwebpreview. Husket navigasjon til denne fanen går til medlemsoversikten. Legacy og lagrede fordelsregler endres ikke.

## Hva må kundesideprosjektet gjøre?

Oppdater den allerede installerte `__expwebpreview/bridge.js` med den oppdaterte referansen i `docs/expwebpreview-customer/bridge.js`. Behold kundesidens eventuelle egne tilpasninger, særlig dens innholdsklargjøring og tellings-/skrivesperrer. Ikke erstatt egen tilpasset integrasjon blindt.

Det nye tillegget er `headerStyle` på eksisterende validerte `ready`- og `layout`-meldinger:

```js
{
  headerHeight: 96,
  headerStyle: {
    background: "rgb(41, 79, 135)",
    color: "rgb(255, 255, 255)",
    fontFamily: "Georgia, serif",
    borderRadius: "8px"
  }
}
```

Dette er **tilleggsfelt** til den eksisterende kontrakten. Behold `scope`, `version`, `channel`, riktig mottakerorigin og nødvendige bekreftelser av tellings- og skrivevern. Eksemplet over er bare layoutdelen, ikke en komplett ferdigmelding.

Beregn layouten fra det faktiske headerelementet, helst merket `data-exp-header`. Bruk lesbar tekstfarge fra navigasjonen, ikke en tilfeldig logo-/ikonfarge. Meld endringer ved responsiv størrelse og eventuelle dynamiske tema-/headerbytter. Portalen godtar bare avgrensede farge-, font- og radiusverdier; den kjører ikke CSS eller kode fra meldingen.

Eldre installerte koblinger som bare sender høyde fungerer fortsatt. De bruker nettsideoppsettet som designreserve, men kan ikke rapportere faktiske responsive stilavvik.

Ingen nye databasetabeller, kolonner, nøkler eller betalingsendringer er nødvendige.

## Undersøk lasting uten kundeopplysninger

I konsollen i **Super-portalens ramme**, ikke kundesidens ramme:

```js
PortalPreviewDiagnostics.snapshot()
```

Resultatet inneholder bare varigheter og tellere:

- `connection`: forespørsel om sikker tilkobling
- `customer`: tiden fra tilkoblingssvaret til bekreftet kundeside
- `refresh`: oppdatering etter lagring, eventuelt utsatt av aktiv inline-redigering
- `reloads`: antall oppdateringsforsøk

Ingen tokens, persondata eller besøksadresser registreres. Målingene finnes bare i nettleserminnet og sendes ikke til en ekstern tjeneste. Innloggingsrammen har også en lokal Performance-måling kalt `exp-preview:login-ready`.

Ved treghet må tilkobling og kundesidetid vurderes separat. En lang kundesidetid kan skyldes kundesidens server, ressurser eller egen klargjøringskontroll; den kan ikke fjernes ved å hoppe over tellingsvernet.

## Kontroller før utrulling

- Mørkt og lyst kundetema, 320/390 px mobil og desktop.
- Faktisk høyde over og under den tidligere 64–150 px-grensen.
- Vanlig innlogging, feil/tidsavbrudd, ny tilkobling og eksplisitt legacy-valg.
- Lagret endring, uendret lagring og flere endringer under en treg oppdatering.
- Beholdt adresse, rulleposisjon, Admin/Kundevisning og nyopprettet tjeneste.
- Ingen ekstra besøk/nyhetsklikk, også mens øya er deaktivert.
- Ingen Fordeler-fane i expwebpreview; medlemslister, planer og øvrige medlemsflyter tilgjengelige. Legacy uendret.

De automatiserte nettlesertestene bruker isolerte servere og syntetiske data, ikke innlogging eller skriving i produksjon. Målt forbedring i en kontrollert test er ikke en garanti om samme lastetid på det publiserte nettstedet.
