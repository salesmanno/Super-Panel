# Registreringsvarsler – legacy og expwebpreview

## Atferd

- Begge visninger bruker faktisk opprettelsestidspunkt på påmeldinger, direkte billettkjøp, leieforespørsler, leieavtaler, medlemskap, fornyelser, salgsordrelinjer og timebestillinger. Ventende registreringer er med.
- Utgangspunktet hentes fra brukerens forrige `tenant_admins.last_login`, fanget før innloggingen oppdaterer kolonnen. Førstegangsbruk uten innloggingshistorikk starter nå, ikke med hele kundehistorikken.
- Uleste registreringer overlever sideoppdatering og ny innlogging. Lesestatus er per bruker, bedrift og tjeneste.
- Eksisterende toast-system gir beskjed ved innlogging og nye registreringer underveis, med kontroll hvert 10. sekund. Toasten åpner ingen liste automatisk. Automatisk lukking av toast kvitterer ikke ut noe.
- Andre eksisterende transportvarsler, som betaling mottatt og kansellering, beholdes med sin tidligere behandlingsflyt. Gamle registreringsflagg brukes ikke som ekstra kopier av den nye registreringsoversikten.
- I expwebpreview: velg **Se på** i øya og trykk på tjenesten i den faktiske previewen. Et ferskt aktivitetsoppslag åpner modallisten når nye registreringer finnes. **Se tjenesten** åpner kundesidens egen detaljvisning uten kvittering. Uten nye registreringer åpnes kundesidens detaljvisning direkte, ikke en forenklet portalvisning. Det finnes ikke et eget «Se mer»-øyvalg. Berørte tjenestekort markeres diskret grønt i Admin-modus.
- I legacy: åpne en tjeneste fra varseloversikten.
- Betalte/godkjente registreringer vises uten godkjenningsknapper. Ventende arrangementspåmeldinger og utleieforespørsler bruker eksisterende godkjenning/avslag. Gratis timebestillinger bruker eksisterende svarflyt, inkludert dens e-postregler.
- Vellykket behandling kvitterer **bare den behandlede registreringen** og lukker vinduet. Andre registreringer forblir uleste.
- **Jeg er oppdatert** kvitterer de innlastede registreringene for valgt tjeneste og lukker vinduet. Lange lister har **Vis flere**. Lukkekrysset i listen lukker uten kvittering.
- Aktiv lukking av et registreringsvarsel kvitterer bare valgt tjeneste. Nye registreringer som kommer etter at gjennomgangen startet, beholdes. Feil ved behandling/kvittering lar vinduet stå åpent og viser feilen.
- Kvittering oppdaterer `tenant_admins.last_login`. Dette er ikke en forlengelse av øktens `last_activity`; bakgrunnspolling holder ikke brukeren innlogget.

## Ingen nye tabeller eller kolonner

Eksisterende `tenant_polling_tracker` gjenbrukes:

- `polling_source=notice-base:{admin-id}` per bedrift/modul lagrer utgangspunktet.
- `polling_source=notice-read:{admin-id}:{service-id}` lagrer individuell lesestatus for tjenesten.
- Disse interne radene har `action_type=notice_read_state`, `polling_type=internal`, `polling_status=complete`.
- `metadata` inneholder versjon, tidsgrense og nødvendige registreringsnøkler, ikke kundens kontaktdata.
- Store delvis gjennomgåtte lister fordeles i små interne metadatadeler i samme tabell, slik at eksisterende `TEXT`-kolonne ikke må utvides.
- Eksisterende unike nøkkel `(company_id,module_source,polling_source)` beholdes.
- Lesemarkørene blir aldri ventende, firmadelte varsler og endrer ikke andre brukeres lesestatus.

Tilstand opprettes først ved faktisk bruk. Ingen historiske kunde-, ordre- eller medlemsdata oppdateres av oppsettet. Ingen SQL-migrering skal kjøres.

Serveren signerer oversikten som kvitteres, kontrollerer CSRF, bruker, bedrift og gjeldende modultilgang på nytt. Klienten kan ikke selv velge vilkårlige registreringer som skal skjules. Lesestatus komprimeres uten å hoppe over eldre uleste registreringer. Fordi kildene bruker hele sekunder, utelater et frosset listesnapshot det pågående sekundet; disse registreringene kommer med i neste oppslag i stedet for å bli feilaktig kvittert.

## Kundesidekobling for grønn markering

Portalens liste og toast fungerer uten ny kundesidelogikk. **Grønn markering i den faktiske iframe-visningen krever den oppdaterte koblingen på kundesiden.**

**Ekte detaljvisning for tjenester og produkter krever også oppdatert kundesidekobling.** Se `docs/EXPWEBPREVIEW-CUSTOMER-READ.md` for produkt-ID-er, knappekobling, modal-kontrakt og kontrollpunkter.

Oppdater kundesidens `__expwebpreview/bridge.js` fra `docs/expwebpreview-customer/bridge.js`, eller flett inn `syncNotices`, tilhørende stil og behandling av `notices`-meldinger. Behold kundesidens eksisterende klargjørings-, telle- og skrivevern.

Meldingen fra portalen er:

```json
{
  "scope": "salesman-exp-preview",
  "version": 1,
  "channel": "<eksisterende kanal>",
  "type": "notices",
  "services": [
    {"module": "events", "id": "<arrangements-id>", "count": 3}
  ]
}
```

Bruk bare etter eksisterende kontroll av `event.origin`, `event.source`, kanal og versjon. Treff de eksisterende kortene med `data-exp-type` og `data-exp-id`. `reservation` og `reservations` behandles som samme type. Ingen kunde- eller betalingsdata sendes til iframe. Markering fjernes i Kundevisning og når lesestatus oppdateres.

## Verifikasjon

- `bash tests/rental_unavailable_mysql_isolated_test.sh --registration-notices`
- `node tests/registration_notices_browser_test.js`
- `node tests/expwebpreview_browser_test.js`
- `bash tests/company_login_isolated_test.sh`

Databasetestene bruker en separat, midlertidig MySQL-instans, ikke prosjektets kundedata. Nettlesertestene bruker isolerte tjenester og ekte klientkode. Den innloggede produksjonssiden og installasjonen i kundesideprosjektet må kontrolleres separat.
