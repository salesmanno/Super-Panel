# To-do: én sammenhengende preview og administrasjon

Dette dokumentet beskriver kontinuitetskravene. Den nedtrekkbare arbeidsflaten og modulinngangene er innført i Superprosjektet; koblingen for ansattkontroller på den faktiske kundesiden er beskrevet i `EXPWEBPREVIEW-ADMIN-WORKSPACE.md`. Full gjennomgang av den innloggede produksjonsvisningen gjenstår.

## Anbefalt hovedregel

Kundesiden er alltid grunnflaten. Hjem, Tjenester og Om oss i kundesidens navigasjon bytter **side i previewen**. Toppheaderen og øya velger **administrasjonsarbeid**, uten å erstatte grunnflaten. Et administrasjonsvindu skal alltid kunne lukkes tilbake til nøyaktig siden brukeren forlot.

## Prioritert liste

### Presisering av ønsket arbeidsflate

- Admin-headeren skal forbli nede ved fanevalg. Arbeidsinnholdet foldes ut under headeren, uten å bytte bort den faktiske previewen.
- Fjern Nyheter, Om oss-tekst og Tjenester som Admin-header-valg. Innholdsredigering beholdes på previewen og via øya.
- Vis Memberships, Events, Rental, E-post og Økonomi som egne modulstyrte valg i Admin-headerlisten, med eget tilpasset innhold per fane. Krav om tilgang gjelder både synlighet og serverhandlinger.
- E-post beholder dagens fulle klient, med minst tilsvarende plass og brukbar mobilvisning.
- Events samler godkjenning, opprettelse og redigering; Rental samler forespørsler, godkjenning/avslag, stående utleieplan per objekt og objektopprettelse/redigering.
- Rental-bekreftelser følger gjeldende automail-valg og maler.
- Memberships trenger en romslig og fullstendig arbeidsflate: medlemsoversikt med søk, plan/statusfiltre, medlemsdetaljer, manuell innlegging med kundegjenbruk, planer, fornyelser, kanselleringer og betaling. Behold fordelshåndteringen, tydelig skill person fra medlemskap og betaling, og bevar listekontekst ved retur fra handlinger.
- Flytt ansatte og modultildeling til ansattlinjen på Om oss. Vis et lite overlagt tannhjul per ansatt og en legg til-inngang også ved tom liste.
- Ikke fjern økonomi, medlemsadministrasjon eller andre eksisterende rettigheter som en utilsiktet del av oppryddingen.

Listen nedenfor er overordnede kontinuitetskrav. Der den tidligere omtaler separate modulvinduer, erstattes disse av den vedvarende nedtrekkbare arbeidsflaten ovenfor.

1. **Bevar previewkontekst ved alle innganger.** Samle faktisk adresse, aktiv kundeside, scrollposisjon og Admin/Kundevisning før arbeidsvinduer åpnes. Ikke naviger til intern «Om oss» fordi brukeren besøkte kundesidens Om oss.
2. **Fjern overraskende toppfane-overganger.** Klassifiser hvert toppvalg som enten sidenavigasjon eller administrasjonsverktøy. E-post, økonomi, ansatte og systeminnstillinger åpnes i samme etablerte arbeidsramme over eksisterende preview, ikke som en ny løsrevet skjerm.
3. **Gi alle arbeidsvinduer en konsekvent retur.** Vis kontekst som «Tjenester / [valgt tjeneste]» og en tydelig «Tilbake til nettsiden». Behold fast vindusstørrelse ved bytte mellom Rediger, Skjemafelt, Betalingsmetoder og Se på. Unngå nestede modaler.
4. **Bevar lesing på kundesiden.** Nyheter i Se på skal bruke nettstedets faktiske leser. Ikke bygg en separat portalversjon. Kundevisning skal føles som samme nettsted, bare uten administrasjonsavskjæring.
5. **Samordne øya og valgt tjeneste.** Etter valg av tjeneste beholdes denne ved handlingsbytte inne i vinduet. Ikke krev at brukeren lukker og velger samme kort på nytt.
6. **Gjør tilbakeknapp forutsigbar.** Første tilbake lukker arbeidsvinduet; neste går tilbake i kundesidens historikk. Unngå doble historikkoppføringer og bekreft forkasting ved ulagrede endringer.
7. **Oppdater uten konteksttap.** Reload bare etter bekreftet reell lagring. Behold adresse og posisjon; ikke erstatt hele innloggingsanimasjonen ved hver mindre endring. Ved feil skal samme vindu beholde inndata og gi nytt forsøk.
8. **Kontroller mobil og tastatur.** Samme mentale modell på 390 px og desktop, synlig lukk/retur, riktig fokus tilbake til åpneren, ingen footerhopp eller øy som endrer previewens høyde.
9. **Koble promotert tjeneste til den faktiske renderen.** Følg egen koblingsbeskrivelse. Bruk passende, datostyrte overskrifter. «Årets siste arrangement» gjelder arrangementet med senest startdato i desember i inneværende år, nærmest nyttår; ikke et vilkårlig tidligere desemberarrangement.
10. **Godkjenn hele turer, ikke bare enkeltknapper.** Test Om oss → Tjenester → åpne topptjeneste → rediger → betalingsmetoder → lagre → retur, og Tjenester → E-post → velg arrangementspåmeldte → avbryt → samme tjenesteside.

## Fordeling mellom prosjektene

- **Superportalen:** arbeidsramme, valgte objekter, toppheader, øy, tilgangskontroll, lagring og retur.
- **Kundesiden:** faktisk sidenavigasjon, nyhetsleser, korrekt toppvisning, scroll og bekreftet tellingsfri rendering.
- **Broen:** validerte meldinger om side, lokasjon, valgt objekt, ferdig rendering og reload. Behold origin-, source- og channel-kontroll. Ingen nye tellende reservevisninger.

## Ferdig når

Brukeren kan fullføre hver tur over på mobil og desktop uten å miste siden, valgt objekt eller veien tilbake. Ingen utilsiktede klikk/besøk telles, og uendret eller avbrutt redigering utløser ingen reload.
