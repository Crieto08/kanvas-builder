# Kanvas Event Builder

Böngészős 3D rendezvénytervező a Kanvas helyszínhez. A látogató bejárhatja a helyszínt (kívülről befelé), berendezheti a 3 zónát, saját képet/videót tehet a vetítőfelületekre, kijelzőkre és nyomtatott elemekre, majd időpontot választ (kiállítás + főpróba) és árajánlatot kap.

## Funkciók

- **3D nézet** – Blenderből besütött (Cycles bake) valósághű fények, szabad körbenézés (húzás), mozgás (görgő / W-A-S-D), dupla katt a padlón: odasétál.
- **Séta** – a Blender `Kanvas_Walk_anim` kameraútvonala alapján kintről befelé vezet, a végén a vetítőterembe.
- **Térkép nézet** – felülnézeti alaprajz, zónákra ugrás, tárgyak mozgatása felülről is.
- **3 zóna** – Bejárat, Előtér, Vetítőterem; zónánként ajánlott katalógus (vagy „Összes”).
- **Berendezés** – 42 elem (bútor, pult, B-Frame elemek, roll-up, kiosk, TV, csokiszökőkút, széksor, bankettasztal, jógamatrac, pódium, autó forgó pódiumon, növények…). Gizmóval mozgatható/forgatható (G / E / R / Del / Ctrl+D). Csak a felhasználó által lerakott elemek mozgathatók, a helyszín alapberendezése fix.
- **Falra szerelhető elemek** – plakát, képek: kattints egy falra, utána a fal síkjában mozgatható.
- **Alap berendezés** – a kinti fák, a bejárati B-Frame, a kanapé, a dohányzóasztal és a növények alapból a helyükön vannak, ingyenesek, de mozgathatók és törölhetők („Restore venue décor” visszarakja). Fix: TV, kiosk, recepciós pult.
- **Kész grafikák** – minden kijelzőn/vetítőfelületen éles alapkép (`public/presets`, `public/config/presets.json`), galériából választható; saját feltöltés felárral. Előtéri fal: molinó / semmi / 2 keretes kép.
- **Teremvilágítás** – Auto/On/Dim/Off; Auto módban vetítéskor besötétedik a terem, így látszik a tartalom.
- **Saját grafika** – kép vagy videó (mp4/webm) a 3 vetítőfalra + padlóra, az előtéri TV-re, a kioskra, a falon lévő molinóra, a bejárati B-Frame táblára és minden nyomtatható/kijelzős tárgyra. A fájlok csak a böngészőben maradnak.
- **Árajánlat** – óradíj × órák (helyszín) + főpróba óradíj × órák + tárgyak bérlése (alkalmanként, vagy `itemPricing: "perHour"` esetén óránként) + telepítés + grafikai felületek + ÁFA. PDF letöltés (nyomtatás), ajánlatkérés e-mailben, terv mentése/betöltése JSON-ban, automatikus mentés a böngészőbe.
- **Órás foglalás** – nap + kezdési időpont + hány óra, külön a kiállításra és a főpróbára. A foglalt órák áthúzva, a részben foglalt napok jelölve; a főpróbának a kiállítás kezdete előtt véget kell érnie.
- Angol felület (minden szöveg: `src/i18n.js`), mobilon is használható.

## Futtatás

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # statikus build a dist/ mappába
```

## Feltöltés GitHubra + GitHub Pages

1. Hozz létre egy üres repót (pl. `kanvas-builder`), majd ebben a mappában:
   ```bash
   git init
   git add .
   git commit -m "Kanvas Event Builder"
   git branch -M main
   git remote add origin https://github.com/Crieto08/kanvas-builder.git
   git push -u origin main
   ```
2. Másold a `github-pages-deploy.yml` fájlt ide: `.github/workflows/deploy.yml` (mappákat hozd létre), commitold és pushold.
3. GitHubon: **Settings → Pages → Source: GitHub Actions**. Ezután minden push buildel és kitelepít: `https://crieto08.github.io/kanvas-builder/`.

## Online (GitHub Pages)

Élő oldal: https://crieto08.github.io/kanvas-builder/ – a Pages a `main` ág `/docs` mappáját szolgálja ki.
Módosítás után: `npm run build:pages`, majd commit + push (GitHub Desktop).

## Beépítés a meglévő weboldalba

A build relatív útvonalakat használ (`base: './'`), így a `dist/` tartalma bármelyik almappába másolható (pl. `/builder/`). Legegyszerűbb beágyazás:

```html
<iframe src="https://crieto08.github.io/kanvas-builder/" style="width:100%;height:100vh;border:0" allow="fullscreen"></iframe>
```

## Amit érdemes átírni (nincs szükség újrabuildelésre)

| Fájl | Mit tartalmaz |
|---|---|
| `public/config/pricing.json` | **Helyőrző árak**: helyszín és főpróba óradíja, min/max órák, felületek díja, ÁFA, pénznem (`currency`, most AED), ajánlatkérő e-mail címe |
| `public/config/catalog.json` | Katalógus: név, kategória, ajánlott zóna, bérleti ár, telepítési díj, modell |
| `public/config/availability.json` | Nyitvatartás (`openFrom`/`openTo`), foglalt idősávok naponként (`"2026-12-04": [["09:00","18:00"]]`), zárva tartó napok, előfutási idő |

Élesben a foglaltságot és az ajánlatkérést érdemes backendre kötni (pl. Google Calendar / Airtable / saját API) – most mindkettő statikus JSON + mailto.

## 3D pipeline (Blender → web)

A `_pipeline/` mappában lévő scriptek a `Kanvas_latvany/Kanvas_WEB_bake_src.blend` másolatból dolgoznak (az eredeti fájl érintetlen):

```bash
# környezet: előkészítés + fénysütés + export (4096 px, 384 minta)
blender -b Kanvas_WEB_bake_src.blend -P _pipeline/env_bake.py -- 384 4096 prep,bake,export
# katalógus elemek exportja
blender -b Kanvas_WEB_bake_src.blend -P _pipeline/catalog_export.py
# hibás textúra-hivatkozások javítása a GLB-kben
python _pipeline/fix_glb.py public/models/*.glb public/models/catalog/*.glb
```

- A helyszín 5 zónára bontva (`room`, `lobby`, `exterior`, `ground`, `upper`), zónánként egy besütött lightmap (`public/textures/lm_*.jpg`) – a weben unlit anyaggal jelenik meg, ezért úgy néz ki, mint a Cycles render.
- A sütéshez a script mennyezeti fénypaneleket ad a vetítőterembe és az előtérbe (az eredeti Corona fények nem jöttek át), és kikapcsolja a world volume ködöt. Erősség: `-- 384 4096 bake 450 450` (utolsó kettő: terem és előtér lámpa W).
- Növények, üveg, a bejárati B-Frame és a molinó külön GLB-ben, valós idejű anyagokkal.
- Új katalógus-elem Blenderből: add hozzá a `catalog_export.py` `ITEMS` listájához, majd a `catalog.json`-hoz `"model": "glb:models/catalog/<név>.glb"`.
- A helyőrző tárgyak (pult, roll-up, székek, autó stb.) kódból készülnek: `src/scene/items.js` – bármikor lecserélhetők valódi GLB modellre.

## Környezet (HDRI)

A helyszín körüli környezet egy HDRI (Circus Maximus, Poly Haven), talajra vetítve (`GroundedSkybox`), így a térkő
a fotó kavicsos terébe fut ki. Fájlok: `public/textures/sky.jpg` (4K, háttér), `sky_m.jpg` (2K, telefon),
`sky_env.hdr` (kis HDR, a valós idejű tárgyak megvilágítása). Elforgatás: `SKY_YAW` a `src/scene/viewer.js` tetején;
a talaj méretaránya: `H` ugyanott. Új HDRI-hoz ugyanígy kell előállítani a három fájlt.

### Utca

A valódi Kanvas egy hosszú, keskeny sétálóutca utolsó egysége. `src/scene/alley.js` (`STREET`) építi fel:
a Kanvas melletti üzletsort (+x felé), a szemközti sort, a Kanvas melletti keskeny bejárót, az utcát lezáró
falat és a fényfüzéreket. A sült térkövön túl a burkolat a `textures/paving.jpg` csempe (a sült térkőből
kivágva, világkoordinátához igazítva, így nincs varrat; előállítás: `_pipeline/glbfix/pave.mjs`).
Az utca szélessége `STREET.zO`; a járható terület a `src/data/zones.js` `WALKABLE` első két téglalapja –
a kettőt együtt kell állítani.

### Homlokzat-javítás (exterior GLB)

A bake forrásában két hiba volt: a felső ablaksor feletti sávnál egy befelé néző panel ült a homlokzat előtt
(feketére sült), a két sarkon pedig egymásra fedő, egysíkú lapok z-fightoltak. A javítás az exportált
`env_exterior.glb`-n fut (újrabake után újra kell futtatni):

```
cd _pipeline/glbfix && npm i
node fix_exterior.mjs ../../public/models/env_exterior.glb ../../public/textures/lm_exterior.jpg ../../public/models/env_exterior.glb
```

A fekete sáv helyére a `textures/facade_band.jpg` csík kerül (`addFacadeBand` a viewer.js-ben).

## Telefonos (könnyített) mód

Telefonon és tableten automatikusan könnyített minőség fut (`src/device.js`), mert a teljes
minőség (6K fénytérképek, 4K árnyéktérkép) több GPU-memóriát kér, mint amennyit egy iPhone enged:

- `public/textures/lm_*_m.jpg` és `sky_m.jpg` – 2K-s fénytérképek / ég (a nagyokból kicsinyítve; újrabake után újra kell generálni)
- `models/catalog/tree_vase_m.glb` – ritkább lombú fa (`catalog_export.py -- tree_vase_m`)
- modell- és feltöltött textúrák lekicsinyítve, 1024-es árnyéktérkép, alacsonyabb pixelarány
- katalógus-előnézetek előre renderelve: `public/thumbs/<id>.webp` (új elemhez: `npx vite`, majd `node tools/thumbgen.mjs http://localhost:5173 <id>`)

Kipróbálás asztalon: `?quality=low`, kényszerített teljes minőség telefonon: `?quality=high`.

## Projektstruktúra

```
src/
  main.js              indítás, mentés
  scene/viewer.js      renderer, betöltés, lightmapek, ég, árnyékfogók
  scene/navigation.js  first-person + térkép navigáció, séta
  scene/editor.js      elhelyezés, kijelölés, gizmó, grafikák tárgyakon
  scene/surfaces.js    vetítőfalak, padló, TV, kiosk, molinó, B-Frame
  scene/items.js       procedurális helyőrző tárgyak
  ui/…                 panelek, naptár, árajánlat
  data/zones.js        zónák, nézőpontok, bejárható terület
public/
  config/              árak, katalógus, foglaltság (szerkeszthető JSON)
  data/                felületek és kameraútvonal (Blenderből)
  models/, textures/   exportált 3D tartalom
```
