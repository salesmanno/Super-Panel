# Nyhetslesing i ekte preview

«Se på» skal bruke kundesidens egen nyhetsåpning, ikke rekonstruere artikkelen i portalen.

Når kundesiden sender et gyldig `select` for `objectType: "news"` og øyas modus er «Se på», svarer portalen gjennom den eksisterende postMessage-kanalen:

```js
{
  scope: 'salesman-exp-preview',
  version: 1,
  channel: /* gjeldende kanal */,
  type: 'read',
  objectType: 'news',
  id: /* valgt nyhets-ID */
}
```

Kundesidekoblingen må håndtere dette etter de samme kontrollene av origin, source og kanal som andre meldinger. Finn den eksisterende nyhetssaken med denne ID-en og åpne kundesidens egen lesefunksjon én gang uten å sende et nytt `select`. Referansen i `docs/expwebpreview-customer/bridge.js` viser en engangs videresending til kortets eksisterende knapp/lenke. Tilpass til den faktiske nyhetsåpneren dersom denne har en egen funksjon.

Alle eksisterende sperrer mot telling, analyse og forretningsskriving skal bestå også under lesing. Ikke åpne en ordinær tellende URL eller et nytt toppvindu som reserve.

Dette krever også oppdatering av koblingen i det separate kundesideprosjektet. Portalendringen alene kan ikke endre JavaScript på kundesidens origin. Ingen nye API-er eller databasekolonner behøves.
