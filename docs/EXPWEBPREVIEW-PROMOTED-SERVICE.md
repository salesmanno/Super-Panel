# Promotert tjeneste – kobling til faktisk kundeside

Portalen lagrer valget i `output_products.promotional_service`. Ingen ny innstilling på kildeobjektet, ingen nye betalingskall, ingen endring av besøk eller klikk. Kolonnen finnes i tilkoblet database. Ingen produksjonsdata eller skjema er endret under implementeringen.

## Kundesideprosjektet må koble inn dette

Dette prosjektet kan ikke endre renderer-koden som kjører på `{subdomain}.salesman.no`. Oppdateringen er derfor ikke automatisk synlig i den eksterne renderen bare fordi portalkoden lastes opp.

1. Les `promotional_service` i den eksisterende, bedriftsavgrensede katalogspørringen. Velg **én** offentlig og aktiv kildepost med flagget 1 som toppvisning. Bruk `product_type` og `product_id` til å hente den ekte tjenestens bilde, tittel, innhold og ordinære lenke.
2. Bruk samme offentlige kildefiltre som ordinære tjenester; et fysisk-kasseprodukt uten nettdisplay skal ikke bli en nettvare av at flagget er satt. Ved slettet, skjult eller inaktiv kilde: bruk automatisk reservevalg uten å skrive til databasen under rendering.
3. Uten manuelt valg: velg én tilfeldig offentlig og aktiv tjeneste ved hver innlasting, på tvers av tjenestetypene. Utløpte arrangementer skal ikke inngå i det tilfeldige utvalget; et eldre arrangement kan fremdeles velges manuelt. Ikke skriv tilfeldig valg til databasen. Ved tomt utvalg vises ingen topptjeneste. Hvis feilaktige gamle data inneholder flere flagg, velg deterministisk én markert post; aldri vis flere topptjenester. Neste eksplisitte lagring i portalen rydder flaggene innen bedriften.
4. Merk hele eksisterende topptjenestevisningen med `data-exp-promotional-service`. Legg bare i bekreftet preview til `tabindex="0"`, passende tilgjengelig navn («Velg toppvisning på Tjenester») og knappesemantikk når Admin er aktiv. Ordinær kundeside skal beholde ordinær lenke og semantikk.
5. Flett promoteringshåndteringen fra `docs/expwebpreview-customer/bridge.js` inn i kundesidens **allerede installerte** bro. Ikke erstatt andre eksisterende funksjoner eller innfør en ekstra bro.
6. Admin-klikk eller Enter/Space på toppvisningen sender eksisterende validerte melding:

```js
{
  scope: 'salesman-exp-preview',
  version: 1,
  channel: previewContext.channel,
  type: 'select',
  objectType: 'promotional_service',
  id: 'services-top'
}
```

Bruk kundesidens eksisterende `post`-funksjon med riktig portal-origin. Portalen åpner sin eksisterende vindusramme, henter fersk katalog fra `GET /api/portal_promotion.php`, og lagrer gjennom samme endepunkt med POST, CSRF og versjonskontroll. Ingen databaseoppdatering skjer fra kundesiden.

7. Kundevisning/Disable skal ikke fange topptjenesteklikket; ordinær, tellingsfri tjenesteinteraksjon gjelder. Eksisterende tellings- og skrivesperrer gjelder fremdeles.
8. Etter faktisk commit sender serveren `X-Portal-Changed: 1`; portalens eksisterende bro ber kundesiden laste samme adresse på nytt og gjenopprette scrollposisjonen. Avbryt, uendret lagring og feil gir ikke reload.

## Overskrifter – ikke lov mer enn kalenderen viser

Portalen leverer `promotion_phrase` per kandidat. Den er et forslag til visning, ikke en ny lagret kolonne. Kundesiden må beregne tilsvarende fra sin komplette, offentlige katalog og lokal dato i Europe/Oslo:

`includes/promotion_display.php` er en selvstendig PHP-hjelper uten sesjon, database eller portalavhengigheter og kan kopieres til kundesiden for identiske regler. Gi `portalPromotionDisplay($products, $today, $companyName)` en komplett liste av offentlig tilgjengelige tjenester **innen én bedrift**, med `id`, `module`, `start_date`, `end_date`, `promotional_service` og eksisterende visningsdata. `$companyName` skal være aktuell bedrifts `tenant_companies.name`, ikke et navn sendt fra klienten. Resultatet er én tjeneste med `promotion_phrase`, eller null ved tom liste. Filtrer kildeaktivitet, nettkanal og offentlig synlighet før funksjonen kalles.

| Situasjon | Overskrift |
|---|---|
| Arrangement med senest startdato i desember i inneværende år | Årets siste arrangement |
| Første publiserte arrangement i inneværende år som ennå ikke er avsluttet | Årets første arrangement |
| Nærmeste kommende arrangement | Vårt neste arrangement |
| Annet manuelt valgt fremtidig arrangement | Kommende arrangement |
| Arrangement som er i gang | Arrangement nå |
| Sist avsluttede arrangement | Vårt siste arrangement |
| Annet manuelt valgt avsluttet arrangement | Tidligere arrangement |
| Utleie | {tenant_companies.name} tilbyr |
| Medlemskap | {tenant_companies.name} tilbyr |
| Salgsvare | {tenant_companies.name} tilbyr |
| Timebestilling | {tenant_companies.name} tilbyr |

«Vårt siste arrangement» betyr sist avholdte arrangement, **ikke** «årets siste».
**«Årets siste arrangement» gjelder siste startdato i desember i inneværende år**, nærmest nyttår. Alle desemberdager kvalifiserer, men bare det seneste offentlige arrangementet får denne betegnelsen. Dagens dato trenger ikke å være i desember. Startdato, ikke sluttdato, avgjør; et arrangement som starter i november og slutter i desember kvalifiserer ikke. Ved samme dato brukes starttid og deretter stabil ID for ett entydig valg. Et arrangement i januar neste år blokkerer ikke årets desemberavslutning. Denne betegnelsen prioriteres foran «Årets første», «Vårt neste» og «Vårt siste» når vilkårene er oppfylt.

Ikke endre toppkortets størrelse, ordinære tjenesteknapper eller kundesidens eksisterende farger for å støtte valget.

## Kontroller sammen i begge prosjekter

- Admin åpner velger fra topptjenesten, men ordinært kort åpner fortsatt sin vanlige handling.
- Velg arrangement, utleie og nettvare; verifiser én markering per bedrift og uendret annen bedrift.
- Velg automatisk; lagre, avbryt og lagre uendret.
- Kundesiden følger nytt valg og riktig overskrift ved uendret adresse og scroll.
- Test årsskifte, arrangement over flere dager, nærmeste fremtidige og eldre manuelt valgte arrangement.
- Disable gir normal interaksjon uten klikk- eller besøkstelling.
