# Samlet administrasjon i expwebpreview

Portalen har nå en vedvarende nedtrekkbar arbeidsflate med egne headerinnganger for Memberships, Events, Rental, Sales, Services, E-post og Økonomi. Services er timebestilling/reservasjonstjenester og krever egen reservations/reservation-modultilgang, aldri Sales-tilgang som reserve. Andre eksisterende verktøy beholdes der brukeren har tilgang. Headeren lukkes ikke ved fanevalg eller vanlig klikk i arbeidsområdet. Lukking/folding av den åpne fanen trekker også headeren opp.

Opprettelse av arrangement, medlemskapsplan, utleieobjekt, salgsvare og reservasjonstjeneste bruker nye trinnvise veivisere direkte i samme arbeidsflate. Gamle opprettelsesskjemaer flyttes ikke inn. Domenelogikk og transaksjoner bak modulene brukes videre; eksisterende redigerings-/behandlingsflyter utenom opprettelse er ikke fullstendig redesignet. Vanlig fanebytte beholder liste-/filtertilstanden. En endret veiviser krever bekreftelse før et utkast forkastes.

Veiviserne laster rettighetskontrollerte valg fra `GET /api/portal_creation.php?module=...` og lagrer med `POST` til samme adresse, med `{module,csrf_token,values}`. Hver forespørsel krever aktiv firmatilgang og tildelt relevant modul, også for firmaveiledere. CSRF og validering gjelder alle fem skriveflyter. Arrangementopprettelse oppretter ingen kobling til medlemskapsplaner og ingen medlemspriser; disse hører til fordelsmodifikatoren.

Etter bekreftet opprettelse tømmes veiviseren, arbeidsflate og header lukkes, og preview lastes på nytt før navigasjon til Tjenester. Bare varer med `visibility='kiosk'` blir på gjeldende kundeside. `both` navigerer til Tjenester som andre nettilbud. Feil beholder utkastet og viser forklaring uten suksessnavigasjon. Ingen nye databasekolonner opprettes av veiviserne.

Memberships har egen søkbar medlemsoversikt med person-/kontaktdata, postadresse, periode, status og betalinger fra `unified_ledger`. Betalingene knyttes via medlemskapets ID (`source_id`) og bedrift, ikke bare kunde-ID. Dermed blandes ikke samme kundes ulike planer. Kun gjennomførte betalinger teller i betaltbeløpet; ventende forsøk vises separat. Oversikten er lesende, og skjuler interne transaksjons-ID-er og ledger-status.

Ansattadministrasjon finnes også under Bedrift og innstillinger, og ved ansattvalg fra previewen. Ansatte registreres uten automatisk å opprette innloggingskontoer. Modultildeling for eksisterende tilknyttede kontoer bruker samme autoriserte brukeradministrasjon som tidligere.

«Inaktiver ansatt» bevarer historikk og deaktiverer tilknyttede innlogginger. Egen bruker og aktive firmaveiledere kan ikke fjernes gjennom denne inngangen. Lagring krever gyldig økt, fersk firmaveilederkontroll, CSRF og samsvarende versjon. Endring og audit skjer i samme transaksjon; uendret lagring gir ingen audit eller preview-reload.

## Tillegg i kundesideprosjektet

Den faktiske kundesiden er et separat prosjekt. For tannhjul på ansattlinjen på Om oss må eksisterende ansattkort merkes med:

```html
data-exp-type="staff"
data-exp-id="FAKTISK_TENANT_STAFF_ID"
```

Flett staff-tillegget fra den eksisterende referansebroen inn i kundesidens installerte bro. Meldingen `admin` har det nye feltet `canManageStaff`; vis bare tannhjulet når både `enabled` og `canManageStaff` er true. Klikk sender eksisterende `select` med `objectType: "staff"` og faktisk ansatt-ID. Portalen verifiserer ID og bedrift på serveren.

Tannhjulet er et lite overlagt kontrollpunkt, ikke en ny innholdsrad som forskyver kortet. Fjern/skjul det i Kundevisning og uten administrasjonsrett. Ingen administrasjonsknapper skal vises utenfor bekreftet preview.

Behold origin-, source- og channel-kontroll, tellingsvern, eksisterende nyhetsleser, promoteringsvalg og reload-flyt. Ingen nye databasekolonner eller kundeside-API-er trengs.

Etter opprettelse kan eksisterende `navigate`-melding nå ha `objectId` i tillegg til `page:'services'`. Eksisterende bro navigerer fortsatt til Tjenester uten dette tillegget. Flett den nye referansebroens `objectId`-håndtering inn dersom siden også skal rulle det nyopprettede kortet inn i synsfeltet. Kortet må være merket med den faktiske kilde-ID-en i `data-exp-id`; ingen kunstige klikk skal sendes. Broen beholder ID-en kortvarig over intern sidenavigasjon og markerer kortet uten å registrere et kundeklikk.

Ved dynamisk klientrendering av ansattkort må den samme dekoreringen kjøres når nye kort monteres. Referansebroen dekorerer kort ved oppstart og admin-meldinger, og følger nye kort med en samordnet endringsobservatør.
