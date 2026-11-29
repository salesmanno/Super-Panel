# Produktbilder og salgskanaler

## Betegnelser

Brukergrensesnittet bruker **Kasse**, **Nett** og **Kasse og nett**. Eksisterende databaseverdier i `sales_products.visibility` beholdes for kompatibilitet:

| Visning | Databaseverdi |
| --- | --- |
| Kasse | `kiosk` |
| Nett | `online` |
| Kasse og nett | `both` |

Dette er ikke tre forskjellige salgsmoduler. Kasse og nett bruker samme produkt, beholdning og produktredigering. Betalingsoppsett er ikke et krav for å opprette eller redigere varen.

## Lagring av bildegalleri

Eksisterende `sales_product_images` brukes:

- `id`: bilde-ID.
- `company_id` + `product_id`: avgrenser bilder til bedrift og `sales_products.id`.
- `image_url`: bildelenke, maksimalt 500 tegn.
- `alt_text`: valgfri alternativ tekst, maksimalt 255 tegn.
- `sort_order`: rekkefølge fra 0.
- `is_primary`: ett hovedbilde.
- `created_at`: opprettelsestidspunkt.

Maksimalt 12 bilder per produkt. Endring av bilder og produktdata skjer i samme transaksjon. Revisjonskontrollen omfatter også bildene, slik at en gammel redigeringsfane ikke overskriver nyere bilder. Uendret lagring beholder bilde-ID-er og revisjon.

`sales_products.img_product` speiler valgt hovedbilde for eksisterende kort og integrasjoner. Eldre produkter med bare `img_product` vises fortsatt. Fjernes alle bilder, nullstilles også dette feltet.

Bildeopplastingen bruker prosjektets eksisterende ImgBB-opplasting. Bare bildelenker lagres i databasen, ikke bildefiler. «Fjern» tar bort produktets bildekobling, ikke nødvendigvis filen hos bildeverten.

## Kundesidens produktmodal

Kundesiden er et separat prosjekt og må koble produktmodalen til dette galleriet:

```sql
SELECT id, image_url, alt_text, sort_order, is_primary
FROM sales_product_images
WHERE company_id = :company_id AND product_id = :product_id
ORDER BY sort_order, id;
```

1. Last bare bilder til et produkt som tilhører gjeldende bedrift og som kunden har tilgang til. Offentlige nettvarer har `visibility IN ('online','both')`; behold øvrige publiserings- og medlemskontroller.
2. Vis hovedbildet først i modalens store bilde. La kunden velge øvrige bilder via miniatyrer eller neste/forrige.
3. Bruk `alt_text` som bildebeskrivelse og escap tekst og URL-er ved HTML-rendering. Godta bare trygge HTTP(S)-adresser eller prosjektets egne rot-relative adresser.
4. Hvis galleriet er tomt, bruk `sales_products.img_product` som tidligere.

`GET /api/sales.php?action=products` returnerer også `products[].images` for den autentiserte administratoren. Kundesiden skal ikke bruke denne adminruten som et offentlig API; den bruker sin eksisterende firmaspesifikke produktlesing.

Ingen ny tabell eller kolonne trengs i den kontrollerte utviklingsdatabasen; tabellen over finnes allerede. Endringene her installerer ikke automatisk et bildegalleri i det separate kundesideprosjektet.
