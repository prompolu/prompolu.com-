# Configurateur pergola en réalité augmentée — PROMPOLU

Outil en marque blanche. Chaque menuisier partenaire reçoit **son propre lien**,
à son nom, qu'il envoie à ses clients. Le client visualise la pergola **à taille
réelle chez lui**, la configure, et renvoie sa demande de devis **au menuisier**
— pas à PROMPOLU. C'est ce qui en fait un argument commercial : le menuisier ne
peut avoir cet outil qu'en achetant ses profilés chez vous.

---

## 1. Mise en ligne et accès réservé

Le site est publié par **Cloudflare Pages** depuis le dépôt privé
`prompolu/prompolu.com-` : chaque mise à jour du dépôt republie le site en une à
deux minutes.

L'espace 3D (`/ar/`, et tous les fichiers `.glb` / `.usdz`) n'est servi qu'avec
un **lien donné par PROMPOLU**. La vérification est faite par Cloudflare, avant
d'envoyer la page ou le moindre modèle 3D (`functions/_middleware.js`) : sans
lien valable, le visiteur voit « Visualisation 3D — accès réservé » et un bouton
WhatsApp vers PROMPOLU. Le reste du site reste public.

Cache des navigateurs : les pages, scripts, styles et données de `/ar/` sont
revérifiés à chaque visite ; les modèles 3D et l'éclairage restent en cache
24 h. Après une modification d'un script, changer aussi le `?v=` de sa balise
`<script>` dans la page (ex. `coulissants.js?v=…`) : un téléphone qui garde
l'ancien script avec la nouvelle page affiche une scène vide.

Projet Cloudflare Pages : `prompolu-com` (production : branche `main`). Chaque
autre branche est publiée à part pour les essais, par exemple la branche
`acces-3d` sur https://acces-3d.prompolu-com.pages.dev — pour y tester un lien
du générateur, remplacer `prompolu.com` par cette adresse dans le lien.

## 2. Donner un accès

Dans le **générateur de codes** (https://cutter-hard.pages.dev/generateur.html),
mode **Espace 3D** : nom du menuisier (ou du prospect), son numéro WhatsApp
(format international, ex. 212661234567), couleur des boutons (facultatif),
logo (facultatif), durée — essai de quelques jours, annuel jusqu'à une date,
ou permanent. Le générateur donne le lien complet :

```
https://prompolu.com/ar/?p=<jeton>
```

- Le nom, le numéro et la date de fin sont **signés dans le lien** : les
  modifier le rend invalide. La demande de devis part sur **ce** numéro.
- À la date de fin, le lien affiche « Votre accès a expiré » et propose de
  contacter PROMPOLU.
- `logo` : déposez l'image dans `ar/logos/` (ex. `bennani.png`) et indiquez ce
  nom de fichier dans le générateur.
- Le menuisier envoie son lien à ses clients ; le navigateur de chacun le
  garde (cookie), et le lien suit dans le QR code et entre les produits.
- Retirer un accès avant sa date de fin : ajouter une liste de liens bloqués
  dans `functions/_middleware.js` (demander au développeur).

## 3. Ce que le client peut régler

| Réglage | Options |
|---|---|
| Finition | RAL 7016, RAL 9016, RAL 9006, bronze anodisé, RAL 9005 |
| Largeur | 3,00 / 3,60 / 4,20 m |
| Avancée | 3,00 / 4,20 / 6,00 m |
| Lames | fermées / inclinées / ouvertes |
| LED | activées, avec ambiance du soir |

Chaque réglage est **inscrit dans l'adresse de la page**
(`?f=ral7016-anthracite&w=420&d=600&s=open&led=1`). Un lien envoyé sur WhatsApp,
ou le QR code affiché à l'écran, rouvre donc **exactement** la même pergola sur
le téléphone du client.

---

## 4. Le QR code, et pourquoi il compte

La réalité augmentée n'existe pas sur un ordinateur : il n'a pas de caméra qui
comprend l'espace. En magasin, le menuisier montre donc la pergola sur son écran,
le client scanne le QR affiché, et la configuration exacte s'ouvre sur **son**
téléphone, prête à être posée sur sa terrasse.

---

## 5. Comment c'est construit

- Les modèles sont **paramétriques** : générés par script à partir des cotes de
  profilés, section 2D extrudée — comme une vraie filière. Ajouter une taille ou
  une teinte = une ligne, pas une modélisation.
- **La couleur et les LED sont appliquées en direct** sur le modèle chargé
  (API scene-graph de `<model-viewer>`). D'où **27 fichiers `.glb` seulement**
  au lieu de 135.
- Les `.usdz` (iPhone) ne peuvent pas être recolorés à la volée — Apple Quick
  Look charge un fichier figé. D'où un `.usdz` par taille **et** par teinte,
  aux lames inclinées.
- **Rendu à l'écran** (`ar/rendu.js`, commun aux quatre pages) : la vue est
  calculée comme une photo. Pendant que le modèle tourne : une image simple.
  À l'arrêt, elle s'affine en deux secondes environ (ombres douces, gorges
  sombres, flou d'objectif, bords lisses), puis plus rien n'est calculé. Un
  téléphone lent tourne avec une image moins fine, et retrouve la pleine
  finesse à l'arrêt. Couleurs « PBR Neutral » fidèles aux RAL, laque satinée
  à grain fin ; RAL 9006 et l'anodisé restent métalliques. Tout cela ne
  change que l'affichage, pas les fichiers ni la vue réelle.
- **Décors** (réglés par `data-decor` sur `<model-viewer>`) : studio, terrasse
  de jour, terrasse du soir quand les LED sont allumées, et mur avec pièce et
  jardin pour les baies et fenêtres. « Dans un mur » est l'affichage par
  défaut ; `mur=0` dans le lien montre le produit seul. Dalles, parquet,
  enduit et pelouse sont calculés. Les jardins `ar/jardin.jpg` et
  `ar/jardin-soir.jpg` sont dessinés par `python3 ar/jardin.py` : ce ne sont
  pas des photos, ne jamais les présenter comme un chantier.
- **Détails des profils** (coulissant, battant, garde-corps, dessinés dans le
  navigateur) : angles coupés d'onglet à 45°, gorge d'ombre sur le dormant,
  parclose biseautée, joints EPDM noirs autour de chaque vitrage, joints de
  serrage et embouts du profil en U Glass Line, poignées à béquille ou de
  tirage. Formes reconstituées pour l'aspect, pas les DXF STRUGAL.
- **Coulissant** (`ar/coulissants.js`) : chaque système STRUGAL (13) a ses
  traits de fiche — profondeur du dormant, masses vues, coupe d'onglet ou
  coupe droite, nœud central (42 mm S86RP, 34 mm S88RP Prime / élevable,
  25 mm S140RP, 20 mm en option S88RP), barrettes polyamide et bicolore sur
  les profils à rupture, seuil plat et levier de levage sur les levants,
  traverses cachées et seuil encastré sur l'Infinity, 3 rails S70P / S90P.
  Double vitrage avec intercalaire, verre physique à l'écran, poignée sur
  chaque vantail ouvrant côté mur, ouverture animée, coupe d'angle façon
  catalogue, mise en situation dans un mur. Éclairage `ar/studio-clair.hdr`
  (refait par `python3 ar/studio-clair-hdr.py`), plus clair pour que les
  montants vus d'en haut ne paraissent pas noirs.
  **Vue réelle du coulissant** : c'est le modèle affiché, aux cotes du client.
  iPhone : `<model-viewer>` le convertit en `.usdz` au toucher (si la
  conversion échoue, repli sur `models-co/`). Android : WebXR dans Chrome ;
  sans WebXR, Scene Viewer avec le modèle statique le plus proche
  (`models-co/`, quatre familles en 2,40 / 3,60 / 4,80 × 2,20 m). Le verre
  passe en verre transparent pendant la vue réelle (Quick Look et la caméra
  WebXR ignorent la transmission).
- **Pergola, garde-corps, battant** (`ar/pergola.js`, `ar/gardecorps.js`,
  `ar/battants.js`, chacun autonome avec sa boîte à outils `kit3d` incluse) :
  pergola à poteaux rainurés, cache-platine, sortie d'eau, bandeaux à
  gouttière et canal LED, lames profilées à joint, embouts, axes et bielle,
  lames animées ; Glass Line (profil en U, joints, embouts, verre feuilleté en
  panneaux, main courante en U) et S80B (platines, cache-platines, main
  courante galbée, pinces à verre, poteaux à 1 m au plus) ; battants S40, S46, S53RP+ (parcloses
  propres à chaque système, polyamide, fiches oscillo-battantes, compas,
  battement, ouverture animée) et portes S45C, ALUDOORS A400K et A200 4FH2
  (rainures et motifs indicatifs). Vue réelle : modèle affiché aux cotes
  exactes, comme pour le coulissant ; fichiers `models/`, `models-gc/`,
  `models-bt/` gardés en repli.
- **Refaire les fichiers du S80B** : après tout changement de
  `ar/gardecorps.js`, lancer `node ar/fichiers-gc.mjs` sur un Mac. Les 130
  fichiers `ar/models-gc/gc-s80b-*` sont récrits avec les cotes de la page. Les
  autres fichiers de repli gardent leur ancien dessin, aux bonnes cotes.
- Poids : `.glb` ≈ 150 Ko, chargé en environ une seconde en 4G. La plupart des
  configurateurs 3D pèsent 5 à 20 Mo et le visiteur part avant la fin.

## 6. Limites à connaître

- **Visuellement fidèle, pas bon pour la fabrication.** Les sections de profilés
  sont reconstituées d'après les spécifications publiées Gaviota Climatika
  (montants 160×160, lames à joint EPDM, gouttière intégrée), pas d'après les
  DXF Gaviota. Suffisant pour vendre. Pas pour découper.
- **Les teintes sont indicatives.** Le rendu écran ne remplace pas un nuancier.
- **Android** ouvre la vue réelle dans le navigateur (WebXR) : la teinte choisie
  est conservée. **iPhone** passe par Quick Look : la position des lames y est
  celle par défaut (inclinées). Coulissant sur iPhone : la baie s'affiche
  ouverte ou fermée comme à l'écran au moment du toucher, sans animation.
- Les cotes affichées sont nominales. Le relevé sur site reste indispensable.
