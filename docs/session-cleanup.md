# Daglig opprydding av innloggingssesjoner

Oppryddingen sletter bare fra `tenant_admin_sessions` der
`COALESCE(last_activity, login_at) < DATE_SUB(NOW(), INTERVAL 14 DAY)`.
En innlogging opprettet for lenge siden beholdes dersom den har nyere aktivitet.
Ingen kontoer, kundedata eller PHP-øktfiler slettes.

Den eksisterende `cron_email_queue.php` kaller nå oppryddingen daglig. Hvis denne
allerede kjøres jevnlig på webhotellet, er ingen ekstra cron-oppføring nødvendig.
Oppryddingen kjøres første gang cron kjører på en ny databasedato.

Alternativt kan webhotellets cron settes til én daglig kjøring, for eksempel kl. 03:15:

```cron
15 3 * * * /usr/bin/php /full/sti/til/prosjektet/cron_session_cleanup.php
```

Bytt PHP- og prosjektstien til serverens faktiske stier. Det er ikke lagt inn en
cron-oppføring på det eksterne webhotellet fra Replit. Tidspunktet følger cron-serverens tidssone.
Manuell kontroll uten sletting:

```sh
php cron_session_cleanup.php --dry-run
```

En fillås og kjøredato i `.local/state/company-session-cleanup.day` sørger for at
samtidige eller hyppige kall ikke utfører slettingen flere ganger samme dag på
samme installasjon. Mappen opprettes automatisk med begrensede rettigheter.
En mislykket kjøring markeres ikke som utført og prøves igjen ved neste kall.
Filen inneholder bare dato, aldri sesjonsidentifikatorer.
