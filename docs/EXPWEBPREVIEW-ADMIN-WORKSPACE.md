# Samlet administrasjon i expwebpreview

Portalen har nå en vedvarende nedtrekkbar arbeidsflate med egne headerinnganger for Memberships, Events, Rental, Sales, Services, E-post og Økonomi. Services er timebestilling/reservasjonstjenester og krever egen reservations/reservation-modultilgang, aldri Sales-tilgang som reserve. Andre eksisterende verktøy beholdes der brukeren har tilgang. Headeren lukkes ikke ved fanevalg eller vanlig klikk i arbeidsområdet. Lukking/folding av den åpne fanen trekker også headeren opp.

Opprettelse av arrangement, medlemskapsplan, utleieobjekt, salgsvare og reservasjonstjeneste bruker nye trinnvise veivisere direkte i samme arbeidsflate. Gamle opprettelsesskjemaer flyttes ikke inn. Domenelogikk og transaksjoner bak modulene brukes videre; eksisterende redigerings-/behandlingsflyter utenom opprettelse er ikke fullstendig redesignet. Vanlig fanebytte beholder liste-/filtertilstanden. En endret veiviser krever bekreftelse før et utkast forkastes.

Veiviserne laster rettighetskontrollerte valg fra `GET /api/portal_creation.php?module=...` og lagrer med `POST` til samme adresse, med `{module,csrf_token,values}`. Hver forespørsel krever aktiv firmatilgang og tildelt relevant modul, også for firmaveiledere. CSRF og validering gjelder alle fem skriveflyter. Arrangementopprettelse oppretter ingen kobling til medlemskapsplaner og ingen medlemspriser; disse hører til fordelsmodifikatoren.

Etter bekreftet opprettelse tømmes veiviseren, arbeidsflate og header lukkes, og preview lastes på nytt før navigasjon til Tjenester. Bare varer med `visibility='kiosk'` blir på gjeldende kundeside. `both` navigerer til Tjenester som andre nettilbud. Feil beholder utkastet og viser forklaring uten suksessnavigasjon. Ingen nye databasekolonner opprettes av veiviserne.

Memberships har egen søkbar medlemsoversikt med person-/kontaktdata, postadresse, periode, status og betalinger fra `unified_ledger`. Betalingene knyttes via medlemskapets ID (`source_id`) og bedrift, ikke bare kunde-ID. Dermed blandes ikke samme kundes ulike planer. Kun gjennomførte betalinger teller i betaltbeløpet; ventende forsøk vises separat. Oversikten er lesende, og skjuler interne transaksjons-ID-er og ledger-status.

Bedrift og Webside finnes ikke lenger som innganger i adminheaderen i expwebpreview. Bedriftsopplysninger åpnes fra Om oss i Rediger-modus, mens tekst og kart beholder inline-redigeringen. Nettstedsinnstillinger åpnes med tannhjulet nederst til venstre over kundesidens header, på alle sider. Plasseringen følger kundesidens rapporterte headerhøyde, ikke adminheaderen. Ansatte administreres fra overlagte tannhjul på ansattlinjen i Om oss; en seksjonsmarkør gir også inngang til å legge til ansatte. Ansattregistrering oppretter ikke automatisk en innloggingskonto.

Firmaveiledere med ansattkobling arver bedriftens aktive moduler. Ansatte får skjæringspunktet mellom egne tildelinger og bedriftens moduler. Kontoer uten ansattkobling bruker egne tildelinger uavhengig av bedriftens modullisenser. Firma-/nettstedsadministrasjon krever firmaveileder og begge modulene `website` og `ditt_nettsted`; ukoblede kontoer er unntatt veilederkravet, men trenger egne modultilganger. Disse to tilgangene kan ikke delegeres til vanlige ansatte. Tildeling av andre moduler er begrenset til bedriftens aktive moduler som operatøren selv har. Lagring kontrollerer rettighetene på serveren, bekrefter resultatet i databasen og leser det tilbake i grensesnittet.

Medlemsoversikten skjuler avsluttede medlemskap som standard, men tilbyr et eget filter for dem. Aktive medlemskap med fremtidig oppsigelse forblir synlige. Søk er lokalt med autofyll slått av. Sortering finnes bak trelinjeknappen: neste/siste utløp, etternavn og fornavn (norsk alfabet). Adresse, e-post og telefon vises i listen, og kundedetaljer/betalinger åpnes per medlemskap.

«Inaktiver ansatt» bevarer historikk og deaktiverer tilknyttede innlogginger. Egen bruker og aktive firmaveiledere kan ikke fjernes gjennom denne inngangen. Lagring krever gyldig økt, fersk tilgangskontroll, CSRF og samsvarende versjon. Endring og audit skjer i samme transaksjon; uendret lagring gir ingen audit eller preview-reload.

## Tillegg i kundesideprosjektet

Den faktiske kundesiden er et separat prosjekt. For tannhjul på ansattlinjen på Om oss må eksisterende ansattkort merkes med:

```html
data-exp-type="staff"
data-exp-id="FAKTISK_TENANT_STAFF_ID"
```

Flett endringene i `docs/expwebpreview-customer/bridge.js` inn i kundesidens installerte bro, uten å erstatte prosjektets egne integrasjoner. Meldingen `admin` har `canManageStaff` og `staffToolsInParent`. Ved sistnevnte flagg skjules lokale staff-tannhjul; broen sender i stedet `staff-layout` med `anchors: [{id, x, y}]` i iframe-viewportens CSS-piksler, ved adminbytte, scrolling, resize og dynamisk innhold. Portalen tegner tannhjulene over de rapporterte ansattkortene og åpner sitt autoriserte ansattskjema. En gammel bro uten denne rapporteringen kan ikke gi parent-overlegg over en annen origin.

Merk valgfritt ansattseksjonen med `data-exp-staff-section` for et tannhjul som åpner «Legg til ansatt», også når seksjonen er tom. Merk bedriftsprofilen (ikke selve tekst-/adressefeltene) med `data-exp-company-settings` for å åpne bedriftsopplysningene i Rediger-modus. Eksisterende `select` med `objectType: "about"` åpner samme skjema. `data-exp-edit="about"` og `data-exp-edit="address"` beholder inline-redigeringen.

Tannhjulet er et lite overlagt kontrollpunkt, ikke en ny innholdsrad som forskyver kortet. Fjern/skjul det i Kundevisning og uten administrasjonsrett. Ingen administrasjonsknapper skal vises utenfor bekreftet preview.

Behold origin-, source- og channel-kontroll, tellingsvern, eksisterende nyhetsleser, promoteringsvalg og reload-flyt. Ingen nye databasekolonner eller kundeside-API-er trengs.

Etter opprettelse kan eksisterende `navigate`-melding nå ha `objectId` i tillegg til `page:'services'`. Eksisterende bro navigerer fortsatt til Tjenester uten dette tillegget. Flett den nye referansebroens `objectId`-håndtering inn dersom siden også skal rulle det nyopprettede kortet inn i synsfeltet. Kortet må være merket med den faktiske kilde-ID-en i `data-exp-id`; ingen kunstige klikk skal sendes. Broen beholder ID-en kortvarig over intern sidenavigasjon og markerer kortet uten å registrere et kundeklikk.

Ved dynamisk klientrendering av ansattkort må den samme dekoreringen kjøres når nye kort monteres. Referansebroen dekorerer kort ved oppstart og admin-meldinger, og følger nye kort med en samordnet endringsobservatør.
