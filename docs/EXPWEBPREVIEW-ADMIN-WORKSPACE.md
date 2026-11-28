# Samlet administrasjon i expwebpreview

Portalen har nå en vedvarende nedtrekkbar arbeidsflate med egne headerinnganger for Memberships, Events, Rental, E-post og Økonomi. Andre eksisterende verktøy beholdes der brukeren har tilgang. Headeren lukkes ikke ved fanevalg eller vanlig klikk i arbeidsområdet.

Modulenes originale skjemaer og hendelser brukes direkte. Fanebytte og sammenfolding beholder monterte modulflater, filtervalg og inndata; ingen preview-navigasjon utløses. «Tilbake til nettsiden» skjuler administrasjonen uten å kassere arbeidsinnholdet.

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

Ved dynamisk klientrendering av ansattkort må den samme dekoreringen kjøres når nye kort monteres. Referansebroen dekorerer kort ved oppstart og admin-meldinger, og følger nye kort med en samordnet endringsobservatør.
