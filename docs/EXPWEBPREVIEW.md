# expwebpreview – ekte kundeside i administrasjonen

## Hva som finnes i Super-Panel

`tenant_admins.view_mode` støtter nå `legacy`, `wpreview` og `expwebpreview`.
Den nye modusen er kun eksplisitt opt-in; ingen eksisterende brukere eller databaserader er endret.
Eksisterende VARCHAR(32)-kolonne er tilstrekkelig. Ingen ny tabell eller nøkkelsett behøves.
Aktivering skal bare gjøres på valgt administratorkonto, ikke hele bedriften:

```sql
UPDATE tenant_admins
SET view_mode = 'expwebpreview'
WHERE id = 'VALGT_ADMIN_ID'
  AND company_id = 'VALGT_BEDRIFTS_ID';
```

Bruk parameterbinding når dette gjøres gjennom appkode. Ikke kjør eksempelet med uendrede plassholdere.
Tilbakeføring skjer ved å sette samme bruker til `wpreview` eller `legacy`.

Portalen:
- Leser bedriftens faktiske, validerte subdomene og POST-er en kortlivet, tilfeldig tillatelse til `/__expwebpreview/entry.php` på kundesiden.
- Laster ALDRI ordinær `/` som reserve når preview-støtte mangler. Bare riktig origins klar-signal med riktig kanal viser rammen.
- Beholder den eksisterende øya, handlingene, Ny-menyen, tilganger og den felles modalen.
- Ved innlogging lastes portalen og den faktiske kundesiden parallelt med bedriftsdata, bak den eksisterende bedriftsfargede animasjonen. Samme ferdiglastede visning avdekkes når data er ferdig forsøkt hentet og kundesiden har bekreftet preview. Ved tilkoblingsfeil avdekkes portalens feilflate; ingen ordinær kundeside brukes som reserve.
- Har Disable i øya. Enable vises fast i øvre høyre hjørne bare mens øya er deaktivert, og skjules igjen ved aktivering. Disable skjuler øya og slår av administrativ klikkfangst, ikke tellingsfritaket.
- Leser `X-Portal-Changed: 1` fra vellykkede JSON-svar på samme origin. Signalet sendes fra den eksisterende audit-/transaksjonsflyten først når faktiske endringer er committed. Avbrutt, uendret eller tilbakerullet lagring gir ikke et nytt signal.
- Støtter både fetch- og XHR-baserte skjema. Endringer samles før én ny innlasting av renderen; adminportalen og åpent skjema blir stående.
- Ber kundesidens bro om `location.reload()`, slik at gjeldende sti, query og hash bevares. Broen gjenoppretter scrollposisjon hvis samme adresse fremdeles finnes.
- Fornyer tillatelsen via Prøv igjen ved utløp. Den gjenbrukes ikke på en annen bedrift eller etter utlogging.
- Ved feil eller tidsavbrudd tilbys «Åpne i legacy». Lenken åpner `/pages/company_dashboard.php?portal_view=legacy` i hele vinduet, uten å endre `tenant_admins.view_mode`. Ingen automatisk overgang til tellende kundeside skjer.
- Kundesiderammen rendres bak en heldekkende lasteskjerm, med interaksjon sperret frem til godkjent `ready`. Ikke skjul den med `display:none` under innlasting: kundesidens layout-/animasjonsbaserte klar-signal kan ellers stoppe. Portalens tidsgrense er 75 sekunder, slik at kundesidens innholdskontroll på opptil 50 sekunder rekker å svare; bedriftsanimasjonens reservevalg vises senest etter 90 sekunder.

**Viktig avgrensning:** Portalen er ikke alene nok. Det er ikke mulig å bevise tellingsfritak med et kosmetisk overlay. Endringene under må installeres i kundesideprosjektet og kontrolleres før normal bruk.

## Instruksjon til agenten på kundesiden

### 1. Installer koblingsfilene – dette er kildekode, ikke en ny app

Kopier filene i `docs/expwebpreview-customer/` til en mappe `/__expwebpreview/` i kundesidens webrot:

- `bootstrap.php`
- `entry.php`
- `bridge.js`
- `inline-editor.js`
- Kopier `config.example.php` til `config.php`.

Sett `portal_origin` til den nøyaktige, betrodde portaladressen. Ikke bestem den fra innkommende Origin/Referer.
Behold `integration_ready = false` til ALLE integrasjonspunktene under faktisk er implementert.
Denne bryteren er en eksplisitt installasjonsbekreftelse, ikke automatisk bevis på at alle tellere er sikret.
Bruk eksisterende kundeøktoppsett også i entry; hvis dette krever en egen initfil, sett `session_bootstrap` til en statisk absolutt sti til den. Ikke bruk portalens adminøkt eller admincookies her.

### 2. Kjør kontrollen før forretningskode – alle sider OG API-er

Inkluder bootstrap globalt, før noe telles eller sendes. La eksisterende tenantoppløsning kjøre og kontroller bedriften FØR innhold lastes.

```php
require_once __DIR__ . '/__expwebpreview/bootstrap.php';
// Eksisterende kode løser bedriften. Ikke hent company_id fra preview-URL-en.
expCustomerGuard((string) $companyId);
$isPreview = expCustomerIsPreview();
```

Funksjonene gjør ingen konfigurasjons-/nettverksoppslag for ordinære forespørsler uten preview-markør.
Preview må ha en gyldig kundesideøkt OG markøren `_exp_preview` / headeren `X-Exp-Preview-Context`.
Markøren er en kanalidentifikator, ikke en tillatelse. Ugyldig preview skal avvises med 403, aldri falle tilbake til tellende kundemodus.
Serveren verifiserer tillatelsen hos portalen for hver preview-forespørsel; ikke cache dette offentlig.
Øktlåser må slippes når appens eksisterende praksis tillater det, før lange renderer/API-kall.

Tillatelsen er en tilfeldig bearer-verdi over HTTPS, sendt i POST og lagret bare server-side hos kundesiden. Den varer i 20 minutter og har ikke admin- eller skriverettigheter.
Portalen holder den i en privat midlertidig mappe og verifiserer fortsatt innlogging, bedrift og tilbakekalling ved hvert oppslag.
Serveromstart som fjerner midlertidige filer gjør tillatelsen ugyldig; brukeren kan koble til på nytt.
Ikke logg POST-kroppen til entry/verifikasjon, token eller sesjons-ID-er.

### 3. Sett tellere og analyse bak serverkontrollen

Finn og beskytt ALLE steder som skriver nyhetsklikk, sidevisninger, besøks-/konverteringstall, popularitet, produktvisninger og liknende.
Dette inkluderer første HTML-forespørsel, detaljsider, API-er, asynkrone kall, tellende GET-ruter og eventuelle redirects.

```php
if (!$isPreview) {
    // Eksisterende oppdatering av Clicks / besøks- eller visningsteller.
}
```

Ikke skriv analyseposter og filtrer dem bort i ettertid: ingen slike poster skal opprettes.
Ikke rendrer Google Analytics, Tag Manager, Meta-piksler eller andre sporingsskript/bilder i preview.
Ikke sett opp service worker som kan svare med vanlig kundeside eller omgå preview-kontrollen.
Unngå å gjenbruke tidligere registrert service worker for preview; test med eksisterende nettlesercache også.

Vanlige HTTP-tilgangslogger og drift-/leverandørstatistikk vil fremdeles kunne registrere trafikk. «Uten telling» gjelder appens tellere og integrert analyse, ikke fravær av nettverkstrafikk.

### 4. Sperr ekte innsending og andre bivirkninger server-side

Før registrering, bestilling, Vipps-/Stripe-opprettelse, betaling, e-postkøskriving og øvrige forretningsendringer:

```php
expCustomerBlockWrites();
// Eksisterende kontroll og behandling av en ordinær kundeforespørsel.
```

Dette gjelder også GET-ruter som faktisk endrer tilstand. Ikke gjør unntak bare fordi det er GET.
Klientbroen sperrer skjema, POST/fetch, XHR-skriving og sendBeacon som ekstra vern, men er IKKE en sikkerhetsgrense.
Preview oppretter ikke ekte testkjøp. Ordinær kundeside uten preview bruker fortsatt sine eksisterende regler.

### 5. Legg til små markører på eksisterende kort og navigasjon

Ikke gjenbygg eller endre designet. Sett markørene på kundesidens faktiske kort:

```html
<article data-exp-type="news" data-exp-id="ANNOUNCEMENT_ID">…</article>
<article data-exp-type="events" data-exp-id="EVENT_ID">…</article>
<article data-exp-type="rental" data-exp-id="RENTAL_OBJECT_ID">…</article>
<article data-exp-type="membership" data-exp-id="MEMBERSHIP_PLAN_ID">…</article>
<article data-exp-type="sales" data-exp-id="SALES_PRODUCT_ID">…</article>
<article data-exp-type="reservations" data-exp-id="RESERVATION_SERVICE_ID">…</article>
<a href="EKSISTERENDE_HJEMRUTE" data-exp-nav="home">Hjem</a>
<a href="EKSISTERENDE_TJENESTERUTE" data-exp-nav="services">Tjenester</a>
```

Bruk kildeobjektets ID på tjenester, IKKE `output_products.id`.
Portalen finner igjen objektet i sin egen bedrifts-/modulavgrensede katalog. Ingen felter eller navn fra iframe-meldingen brukes som autorisasjon.
Sett `<html data-exp-page="home">` / `"services"` etter gjeldende side. For detaljsider brukes den relevante foreldresiden.
HTML-escape markørverdiene med eksisterende praksis.
Med Admin PÅ stoppes kundens ordinære klikk før riktig adminhandling åpnes. Med Disable går de ordinære lenkene gjennom.

#### Header, Om oss-tekst og kart

Legg disse markørene på de eksisterende elementene, uten å bygge om kundesiden:

```html
<header data-exp-header>… <a href="/" data-exp-logo>Eksisterende firmalogo</a> …</header>
<div data-exp-edit="about">Eksisterende Om oss-tekst</div>
<div data-exp-edit="address">Eksisterende kart eller kart-iframe</div>
```

`data-exp-header` skal omfatte den faktiske headeren som adminlaget skal dekke. Broen måler høyden ved innlasting og ved størrelsesendring. Klikk på logo, `displayAdminHeader()` eller en kort oppoverbevegelse fra sidens topp åpner adminlaget. Vanlig scrolling nedover skal ikke åpne det.

Merk bare tekstområdet med `data-exp-edit="about"`, ikke hele Om oss-siden. I administrativ redigeringsmodus kan teksten redigeres på stedet med Lagre/Avbryt. Kartets wrapper får «Endre adresse», som åpner gateadresse, postnummer, poststed og land direkte ved kartet. Disse feltene sendes til portalen; kundesidens egne API-er får fortsatt ikke skriverettigheter i preview.

Portalen bruker `/api/portal_preview_content.php`, eksisterende innlogging, bedrifts-/modultilgang og CSRF-kontroll. Om oss redigeres i `tenant_website_config.about_us_content` når dette inneholder tekst, ellers i `tenant_companies.about_us`. Kartet bruker ikke-tom `tenant_website_general.contact_address`, ellers firmaets `address_street`, `address_zip`, `address_city`, `address_state`, `address_country`. Adressevinduet viser og bevarer eksisterende overstyring; den fjernes bare hvis brukeren selv tømmer feltet. Ingen nye kolonner trengs. Vanlig Om oss-innhold sendes som ren tekst ved redigering; en uendret eksisterende HTML-verdi beholdes ved uendret lagring.

Escape ren tekst ved HTML-rendering med eksisterende sikre funksjoner; ikke kjør eller sett ny tekst direkte som HTML. Bygg kartadressen med korrekt URL-koding, ikke ubehandlet strengkonkatenering.

Oppdater både `bootstrap.php`, `bridge.js` og den nye `inline-editor.js` på kundesiden. Det holder ikke å oppdatere bare portalen. Med Disable eller Se på skal tekst og kart ikke få redigeringskontroller. Ulagret redigering skal ikke bli overskrevet av automatisk refresh.

Alternativt kan kundesiden bruke eksisterende `select`-meldinger for `about`, `company_address` og `staff` i stedet for inlinefelter. Dette åpner portalens felles vindu med ferske, autoriserte data. Ingen kundeside-API-er eller skriverettigheter skal opprettes for dette. Se [Om oss-koblingen](EXPWEBPREVIEW-ABOUT-EDITING.md). Ikke legg begge redigeringsmarkørene på samme element; velg inline eller portalvindu.

### 6. Injiser broen FØR kundesidens egne skript

Etter gyldig serverkontroll, i `<head>`:

```php
expCustomerClient();
```

Ingen bro injiseres for ordinære besøk.
Gyldig preview får `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag` og avgrenset `frame-ancestors` for portalen.
Tilpass server-/proxyoppsett hvis det tvinger `X-Frame-Options: SAMEORIGIN` eller en strengere `frame-ancestors` også for preview; ikke fjern beskyttelsen fra alle sider.
Behold andre CSP-direktiver. Hvis appen bruker CSP-nonce, tilpass broens script-tag til eksisterende nonce før aktivering; ikke slå av scriptbeskyttelsen.

Broen:
- Sender typed ready/select/location-meldinger med spesifikk origin og kanal.
- Håndterer Disable/Enable uten å bygge om kundesiden.
- Bevarer markøren ved lenker, History API og API-kall på samme origin.
- Sperrer utgående lenker og mutasjoner i preview; ikke la kundeskript navigere direkte ut til en vanlig, tellende side.
- Lagrer scroll ved omlasting og venter på lastede ressurser/skrifter før ready.

**Etterprøv alle programmatisk utløste navigasjoner** (`location.assign`, redirects og egen router), slik at de også bevarer preview-konteksten; broen kan ikke overstyre nettleserens Location-objekt generelt.
Alle redirects på server må bevare markøren. Bruk aldri en vanlig offentlig side som automatisk fallback.
Hvis den åpne saken slettes, vis en tellingsfri «Saken finnes ikke»-flate med broen og en lenke tilbake innenfor preview.
Hvis rammeverket bruker andre origins for API-er må de tilpasses eksplisitt – ikke slipp dem generelt gjennom.

### 7. Verifiser før `integration_ready` settes til true

- Noter appens relevante tellere før og etter første innlasting, nyhetsåpning, navigasjon, AJAX, refresh, Disable og Enable.
- Bekreft ingen endring i tellere og ingen analyse-/sporingskall i nettleseren.
- Bekreft at et ordinært besøk uten markør fortsatt teller som før, også i en annen fane med samme kundeøkt.
- Test forfalsket/utløpt markør, utlogging, bedriftsbytte, feil origin og manglende bro. Ingen skal få en tellende reservevisning.
- Test nytt arrangement, skjuling, prioritet, pris-/fordelsendring og nettsideinnstillinger. Kundesiden skal hente ferske data, samme adresse og gjenopprettet scroll; øya skal beholde sin tilstand.
- Test Avbryt, uendret lagring og feilet lagring: ingen oppfriskning.
- Test mobil og desktop; Enable skal bare vises mens øya er deaktivert, og da ikke forsvinne når kundesiden scroller eller footeren endres.
- Test logo-/scrollåpning og dynamisk headerhøyde, inline tekstlagring, kartets adressefelter, Avbryt, feilet lagring og uendret lagring. Bekreft at brukere uten nettsidetilgang ikke kan lagre.

## Gjenstående installasjonsavhengighet

Filene her er en implementert koblingspakke, ikke bevis for at det andre prosjektets ruter allerede er integrert.
Det andre prosjektets faktiske telle-, analyse-, betalings-, e-post- og navigasjonspunkter må gjennomgås der.
Ikke aktiver `integration_ready` kun fordi entry.php svarer 200.
