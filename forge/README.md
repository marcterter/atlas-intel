# FORGE — séances, diète, pas et bilans dans une seule app

App web installable sur iPhone (PWA) : elle s'ouvre en plein écran depuis l'écran d'accueil et marche hors connexion à la salle.

![Aperçu des écrans](docs/apercu.png)

| Module | Ce que ça fait |
| --- | --- |
| **Séance** | Programmes (Push, Pull…), **séances passées** dès l'onglet Séance (icône horloge en haut, « Dernières séances », « Toutes mes séances » avec un filtre par séance du programme) et pendant la séance (**« Dernière fois · il y a 5 jours › »** à côté de la durée, des séries et du tonnage), **165 exercices** à chercher comme tu les appelles (« tirage poitrine », « squat bulgare », noms anglais du programme du coach, fautes de frappe), séance en direct avec **tes perfs de la dernière fois sur chaque série** et **l'objectif du jour** (charge conseillée : voir plus bas), chrono de repos auto (bip, vibration, −15 / +15 s, **la série qui vient** : « Ensuite · Curl marteau · série 3 · 20 × 9 », et la **note de l'exercice** à écrire ou dicter d'un geste ; pas de chrono après la dernière série prévue du programme, une séance libre garde le sien), **série supprimée d'un glissé vers la gauche** (avec « Annuler »), **« Faire maintenant »** pour remonter un exercice à l'endroit où tu en es (machine enfin libre) et **ordre de la séance** à réorganiser en glissant, échauffement / dégressive / échec, supersets, cardio, exercice de remplacement si la machine est prise, notes. Récap de fin : tonnage, records battus, comparaison avec la dernière fois, et ton **compte rendu de séance** (écrit ou dicté). |
| **Diète** | Calories et macros **restantes**, objectifs **Jour ON / Jour OFF** (bascule en un geste sur Aujourd'hui et Diète ; ON tout seul les jours de séance du programme du coach ou dès qu'une séance est faite), **calculateur** sèche / maintien / prise de masse (dépense estimée avec tes pas et tes séances, puis **mesurée** après 2-3 semaines de pesées et de diète), **chaque macro se touche** pour voir les aliments du jour (ou d'un repas) classés par leur apport, **objectif fibres** changé en touchant « / 30 g » sur la ligne Fibres (repère : 14 g pour 1 000 kcal, au moins 30 g), 4 repas, base d'aliments courants intégrée (près de 350 : pommes de terre sous toutes leurs formes, maïzena, pain burger, gaufres…), **recherche tolérante** (pluriels, « de », fautes de frappe, synonymes ; ce que tu manges souvent remonte) et **scan code-barres** Open Food Facts, **ajout rapide** avec des repères pour un repas sans étiquette (buffet asiatique copieux ~2 000 kcal, resto plat + dessert, burger-frites, pizza, kebab, apéro : un geste remplit kcal et macros, à ajuster), **plats de resto à la pièce** dans la base (cherche « resto » : california, sashimi, nem, gyoza, beignet de crevette, riz cantonais, brochettes, perle de coco, poulet rôti, rillettes, saucisson…), aliments perso, **recettes** faites à partir d'autres aliments (ex. pancakes : nombre de parts, nom d'une part « pancake », poids du plat cuit pour peser sa part ; on note ensuite « 3 pancakes », une demi-recette ou des grammes), favoris, **« + » en un geste** dans les récents et favoris (même quantité que la dernière fois), **« Comme hier »** sur un repas vide, **aliment retiré d'un glissé vers la gauche** (avec « Annuler »), **estimation de l'agent ou ajout rapide corrigé en le touchant** (quantité, kcal, macros ; ⚠ quand les macros n'expliquent pas les kcal, sauf pour l'alcool). |
| **Cardio** | Carte sur Aujourd'hui : activité (marche inclinée, vélo, elliptique…), durée, intensité (zone 2, modéré, intense), distance et kcal en option ; le cardio fait pendant une séance s'y ajoute. Total de la semaine et cardio prescrit par le coach (« 60 min zone 2 »). Les minutes vont dans la colonne Cardio du suivi du coach, l'activité dans la note du jour. |
| **Pas** | Pas du jour et 7 derniers jours, envoyés par un **Raccourci iOS** depuis Santé (iPhone + Apple Watch), ou saisis à la main. |
| **Ressenti du jour** | Sommeil (durée + qualité), énergie, motivation, satiété, digestion, eau et note : les échelles du « Suivi journalier » du coach. |
| **Suivi** | Courbe par exercice (charge, volume, 1RM estimé), séries et tonnage par muscle sur 7 jours (aussi depuis Séance → « Volume par muscle »), « Toutes mes séances » en haut. Pesée quotidienne avec **moyenne de la semaine**, bilan hebdo (mensurations, photos face/profil/dos), avant / après. |
| **Google Sheets** | Tout part dans **ton** Google Sheet (onglets Jours, Repas, Séances, Détail séries, Pas, Bilans) puis le script remplit **le sheet du coach** (Suivi journalier + Entraînement). |

Les données vivent sur le téléphone (IndexedDB). Sauvegarde / restauration en JSON dans Profil.

**Bilan du lundi.** Chaque semaine, l'app compare ton poids moyen de la semaine passée (lundi → dimanche, au moins 3 pesées) à celui d'avant, selon ta phase (Profil → Objectifs du jour → Phase, ou en touchant l'objectif dans le bilan ; à l'import, la phase notée par ton coach est proposée sans être imposée : sèche = perdre 0,4 à 1 % du poids par semaine, maintien = ±0,35 %, prise de masse = +0,2 à +0,5 %). Hors de la cible, elle propose ±100 à 200 kcal par jour, pris sur les glucides, les jours ON comme OFF ; si tes apports notés étaient loin de tes objectifs, elle te le dit au lieu de toucher aux macros. Le bilan s'ouvre depuis « À valider » sur Aujourd'hui (« OK » en ligne quand il n'y a rien à trancher) ; tu appliques ou tu gardes tes macros d'un geste, avec « Annuler » juste après ; l'historique est dans Profil → Objectifs du jour.

**Agent de nuit (sans clé API, coupé par défaut).** Il s'active dans Profil → Google Sheets → « Agent de nuit » (et sa tâche planifiée doit tourner). Coupé, la rangée « Noter » garde Cardio et Compte rendu, sans photo de repas, et tes comptes rendus vont directement au bilan du lundi. Activé : sur Aujourd'hui (rangée « Noter » : Cardio, Compte rendu, Photo repas), dans la Diète (« Photo du repas » dans l'ajout d'aliment) et à la fin d'une séance (champ « Compte rendu de séance » du récap, envoyé une seule fois à l'agent de nuit ; « Noter → Compte rendu → Séance · … » ouvre ce même compte rendu), tu déposes une **photo de repas** ou un **compte rendu dicté** au micro du clavier de l'iPhone (ta journée, ta séance). Script v13 : ils partent dans l'onglet « Notes IA » de ton sheet, et les photos dans un dossier privé de ton Drive. Chaque nuit vers 3 h 40, une tâche planifiée Claude, sur ton abonnement, les analyse. Elle estime les aliments (grammes, kcal, macros, doublons avec ce que tu as déjà noté), relève le ressenti (sommeil, énergie…), le cardio et les notes par exercice, puis dépose sa réponse. Les notes qui attendent la nuit tiennent en une ligne sous « Noter » (« 2 notes pour cette nuit »). Au réveil, la boîte « À valider » en haut d'Aujourd'hui (ligne « Agent de nuit · 2 réponses à appliquer ») te propose tout ça : tu coches et tu touches « Appliquer », avec « Annuler » si besoin. Cette boîte regroupe tout ce qui attend une réponse, une ligne chacun, et disparaît quand il n'y a rien : le bilan du lundi (avec les conseils de l'agent de la même semaine), les conseils de l'agent, les réponses de la nuit et les photos de la semaine (vendredi → dimanche). Le matin, tant que la pesée ou la nuit manque, la carte « Ressenti du jour » passe en haut, avec le poids dans le même panneau. Ce que tu as noté toi-même n'est jamais écrasé. La photo est mise à la corbeille de ton Drive une fois analysée. Les comptes rendus partent aussi à l'agent du lundi. Sa consigne est dans [`apps-script/agent-nuit.md`](apps-script/agent-nuit.md).

**Agent IA du lundi.** Chaque lundi matin, une tâche planifiée Claude lit ta semaine dans ton Google Sheet (journées, séances, repas, pesées, contexte : objectif, cibles ON / OFF, fibres, programme) et y dépose ses conseils (onglet « Conseils IA ») ; l'app les affiche dans « À valider » sur Aujourd'hui (avec le bilan du lundi de la même semaine) et dans Profil. Il part de tes notes : l'app lui envoie tout ce que tu as écrit ou dicté ces 4 dernières semaines (comptes rendus de séance et de la journée, notes d'exercice avec les séries de travail, ressenti du jour, bilans, légendes des photos de repas ; la semaine analysée presque en entier, les semaines d'avant en bref), et il répond à celles qui le demandent en les citant (douleur, fatigue, machine prise…). Il lit aussi **« Mon projet »** (Profil → Mon profil : ta prochaine phase, une échéance, ton coach…) et ouvre chaque bilan par un **« Cap »** : la phase en cours, si tu es prêt pour la suivante (par exemple passer du maintien à une prise de masse propre) et avec quels chiffres. Ce contexte repart vers le sheet dès qu'il change, même sans autre donnée. Sa consigne est dans [`apps-script/agent-lundi.md`](apps-script/agent-lundi.md). Il peut aussi donner un conseil par exercice du programme (colonne « Exercices (JSON) », script v8) : il s'affiche dans la séance, sous l'objectif du jour, pendant les deux semaines qui suivent. L'agent utilise un jeton dérivé du tien (Profil → Google Sheets → « Copier le lien de l'agent ») qui ne permet que de lire la semaine et de déposer des conseils.

**Programme proposé par l'agent.** Le lundi, l'agent peut proposer jusqu'à 5 changements de programme chiffrés (« Upper 1 · Tirage vertical : 3 → 4 séries — dos à 8 séries par semaine, sous la zone de 10 à 20 », ajouter, retirer ou remplacer un exercice, reps, RIR). Ils s'affichent dans « À valider » sur Aujourd'hui (« 3 changements de programme à valider ») et dans les conseils : « Appliquer », « Ignorer » ou « Tout appliquer », avec « Annuler » juste après. Tes séances changent dans l'app (pas chez ton coach). L'agent sait ce que tu as appliqué ou ignoré, et reçoit tes séries par muscle (7 jours et moyenne sur 4 semaines). Script v10.

**Macros proposées par l'agent.** Quand ton poids sort de la cible de ta phase, ou quand il juge que tu es prêt pour la suivante (passer du maintien à la prise de masse), l'agent dépose de nouveaux objectifs chiffrés : jour ON, jour OFF, et si besoin la phase et les fibres. Ils prennent la place de la proposition de l'app dans le « Bilan du lundi », ouvert depuis « À valider » (badge « Proposé par l'agent IA », ancien → nouveau, sa raison) et s'affichent dans ses conseils : « Appliquer » met à jour tes objectifs et ta phase (avec « Annuler » juste après), « Garder mes macros » les écarte. Des kcal qui ne collent pas aux grammes (4/4/9) sont recalculées. L'agent sait ce que tu as fait de ses macros et de celles du bilan de l'app. Script v11.

**Photos et myAir pour l'agent.** Dans Suivi → Bilan : face, profil, dos, plus une capture d'écran de ta semaine dans myAir (heures de PPC, événements par heure, masque), prises ou choisies dans ta photothèque entre vendredi et dimanche ; un rappel s'affiche sur Aujourd'hui ces jours-là. Si tu l'acceptes (question à l'enregistrement, ou Profil → Google Sheets → « Photos des bilans »), l'app les réduit et le script les range dans un dossier privé de ton Google Drive, « Forge – Photos des bilans ». Le lundi, l'agent compare ta dernière série (moins de 5 jours) à celle d'environ 4 semaines avant, lit la capture myAir, et te les réclame s'il n'y en a pas. Supprimer un bilan met ses photos à la corbeille du Drive. Script v10 (Google demande l'accès au Drive à l'installation).

**Rattrapage.** Un exercice d'une autre séance du programme, sauté ce jour-là et fait un autre jour (les bras de l'Upper faits avant les jambes), compte pour cette séance-là chez le coach : le script v9 l'écrit sur sa ligne (le même exercice, sinon celui du même muscle, noté « Remplacé par … »), avec « Rattrapé le 27/11 (Lower B) » en note. L'app le détecte toute seule (séance du programme des 6 derniers jours où l'exercice n'a pas été fait) et l'affiche sur la carte de l'exercice ; on peut choisir une autre séance ou le garder dans celle du jour.

**Récap des écarts pour le check-up.** Pour chaque semaine du coach (vendredi → jeudi), le script v12 pose sur la cellule « Semaine N » de ses onglets Entraînement et Suivi journalier une note qui liste ce qui a été fait autrement que prévu : séance faite un autre jour, à la place d'une autre ou pas faite ; exercice remplacé, pas fait, en plus ou rattrapé ; séries en plus ou en moins ; objectifs de l'app différents de l'onglet Nutrition (et ceux changés en cours de semaine), objectif de pas, cardio de la semaine. Aucune case du coach ne change, et une note qu'il aurait déjà mise sur la cellule est gardée. L'app envoie ses séances des 14 derniers jours à chaque synchro (au moins une fois par jour à l'ouverture), donc le récap de la semaine écoulée est complet le vendredi matin ; rien n'est dit des jours d'avant le début du suivi dans l'app. Une séance à toi non reliée à un jour du programme apparaît « hors programme » : relie-la (Séance → la séance → « Relier ») pour que le récap dise quel exercice en a remplacé un autre.

**Séance à toi reliée au programme.** Une séance que tu as créée (« Upper 1 ») peut compter pour un jour du programme du coach : Séance → touche la séance → « Chez le coach, compte pour : Lun. ». Chaque exercice prend la ligne du même exercice chez le coach, sinon du plus proche du même muscle (« Écarté poulie basse » → « Écarté à la poulie sur banc », « Rowing appui poitrine » → « Tirage horizontal machine »). Un bandeau bleu le montre pendant la séance ; touche-le pour choisir une autre ligne ou « hors programme ». Chez le coach, c'est écrit comme un remplacement. Une séance déjà faite se relie depuis son détail (« Relier ») : elle repart vers le sheet, et les rattrapages des jours suivants sont revus (les bras faits mardi remplissent les lignes bras restées vides lundi).

**Charge conseillée.** Pour chaque série, l'app part de la même série la dernière fois (même jour du programme d'abord) et des reps visées par le coach (`10,8,6` = une cible par série, `5-8` = fourchette) :

- cible dépassée (une rep de plus qu'une cible précise, ou le haut de la fourchette) → charge du palier suivant, si l'estimation (1RM d'Epley) dit que les reps visées restent faisables ;
- cible atteinte ou presque → même charge, une rep de plus ;
- nettement sous la cible (3 reps ou plus) → charge allégée, calculée pour retrouver la cible.

Le palier se déduit des charges que tu as déjà utilisées (1,25 kg sur les petits haltères, 2,5 kg à la smith, au moins 2,5 % de la charge à la presse) ; après 4 semaines sans l'exercice, l'app repart des mêmes charges. Pendant la séance, la forme du jour recale la suite : une série faite à environ 2 reps ou plus au-dessus de son objectif fait monter les suivantes (mêmes reps visées, charge recalculée sur ton palier, deux paliers au plus), 2 reps ou plus en dessous les allège ; si la charge ne bouge pas, c'est une rep de plus ou de moins. Sur un exercice sans historique, la suite part de ta série 1 (même charge, reps visées par le coach, un palier de moins si elle a été ratée de 2 reps). L'objectif s'affiche en grisé dans les cases (vert = hausse, jaune = baisse) : ✓ le valide tel quel, ou tape ce que tu as vraiment fait.

---

## 1. Mettre l'app en ligne (Vercel, 5 min)

Le dossier `forge/` est un projet Vite autonome, à côté d'Atlas Intel (rien n'est modifié côté Atlas Intel).

1. Sur [vercel.com](https://vercel.com) : **Add New → Project** → importe le repo `atlas-intel`.
2. **Root Directory** : clique sur *Edit* et choisis `forge`. Vercel détecte Vite tout seul (build `npm run build`, sortie `dist`).
3. **Deploy**. Tu obtiens une URL du type `forge-xxx.vercel.app`.

> Vercel déploie la branche `main`. Tant que le code est sur une autre branche, fusionne-la dans `main` (ou change la *Production Branch* dans Settings → Git).

## 2. L'installer sur l'iPhone

Ouvre l'URL dans **Safari** → bouton **Partager** → **Sur l'écran d'accueil**. Ouvre toujours Forge depuis cette icône : c'est là que tes données sont stockées (Safari et l'icône ne partagent pas les mêmes données).

## 3. Relier Google Sheets (une fois, idéalement sur ordinateur)

1. Crée un Google Sheet vide (`sheets.new`), par ex. **Forge – Suivi**.
2. **Extensions → Apps Script**, efface le code et colle le script copié depuis l'app (Profil → Google Sheets → Guide → Copier le script) : il contient déjà ton jeton et le lien du sheet du coach. Sinon, colle [`apps-script/Code.gs`](apps-script/Code.gs) et remplace `COLLE_TON_JETON_ICI` par ton jeton.
3. **Déployer → Nouveau déploiement → Application Web** — Exécuter en tant que : **Moi** — Accès : **Tout le monde** → autorise.
4. Copie l'URL `…/exec` dans l'app → **Tester et relier**. L'app affiche ce qu'elle a trouvé chez le coach (Suivi journalier ✓, semaines de l'onglet Entraînement).

L'app envoie ensuite automatiquement : au démarrage, au retour dans l'app et quelques secondes après chaque modification (jamais pendant une séance en cours). Hors ligne, les modifications attendent le retour du réseau.

## 4. Les pas automatiques (Raccourci iOS)

Une app web ne peut pas lire Santé : un Raccourci le fait. Le pas-à-pas complet (avec l'URL à coller, jeton inclus) est dans l'app : **Profil → Pas automatiques**. En résumé :

`Rechercher des échantillons de santé (Nombre de pas, aujourd'hui, regrouper par jour)` → `Calculer des statistiques (Somme)` → `Obtenir le contenu de l'URL` : `https://script.google.com/…/exec?action=pas&token=TON_JETON&steps=[Statistiques]`

Puis 2 ou 3 automatisations **Heure de la journée** (13 h, 19 h, 22 h 30) en « Exécuter immédiatement ». iOS bloque Santé quand l'iPhone est verrouillé : un envoi raté est rattrapé par le suivant, ou via le bouton **Envoyer mes pas** de l'app.

## 5. Le sheet du coach

Le script est réglé pour le sheet du coach (`COACH_MAPPING` dans `Code.gs`) :

| Onglet du coach | Ce que l'app remplit |
| --- | --- |
| **Suivi journalier** (une ligne par jour, dates en colonne C dès la ligne 11) | G poids · H sommeil (h, « 1 à 3 » si nuit courte) · I qualité du sommeil · K pas · L cardio (min) · M séance · O énergie · P motivation · Q satiété · R digestion · T calories · U/V/W protéines/glucides/lipides · X fibres · Y eau · AC notes |
| **Entraînement** (12 blocs « Semaine N » côte à côte, bandeaux LUNDI / MARDI / JEUDI / VENDREDI, exercices en colonne B) | Dans le bloc de la semaine en cours, sur la ligne de l'exercice : « POIDS X REPS » au format `55kg x 10 ; 50kg x 11`, « Progressé en POIDS/ CHARGE ? » (OUI / Maintenu / Regressé, ou Nouvel exo) et « Douleurs/ Notes » |
| **Nutrition** (lecture seule) | Objectifs Jour ON / Jour off et pas, repris dans l'app à l'import |

- Les lignes « Moyenne », les formules et les colonnes du coach (Nutrition Phase…) ne sont jamais touchées ; une case n'est écrite que si l'app a une valeur.
- La semaine se retrouve grâce à « Semaine N » (colonne B du suivi journalier) : la séance du 23 novembre va dans le bloc « Semaine 8 ». Une semaine absente de l'onglet Entraînement (après la 12e) est signalée dans l'app.

**Quand tu ne fais pas exactement le programme :**

| Situation | Ce qui est écrit chez le coach |
| --- | --- |
| Exercice **remplacé** (menu ⋯ → Remplacer, machine prise…) | La perf va sur la ligne de l'exercice prévu, avec « Remplacé par … » dans Douleurs/ Notes. « Progressé ? » reste vide : ce n'est pas comparable. |
| Exercice **en plus** | Aucune ligne n'est ajoutée chez le coach (la colonne Exercise est la sienne). Il part dans la note du jour (Suivi journalier, colonne AC) : « Hors programme : Curl marteau (14kg x 12) ». |
| Exercice **sauté** | Sa ligne reste vide. Une note saisie sur l'exercice (« pas fait, épaule ») va dans Douleurs/ Notes. |
| Séance **décalée** (lundi fait mardi, jeudi fait vendredi…) | Elle reste sur son jour (LUNDI…), dans la semaine où ce jour tombe le plus près : la séance du jeudi faite le vendredi, premier jour de la semaine suivante chez le coach, reste dans sa semaine. |
| Même séance **deux fois** dans la semaine | La plus récente est gardée. |
| **Séance libre** | Écrite sur le jour qui partage le plus d'exercices ; sinon tout part dans la note du jour. |
| Semaine **pas encore créée** par le coach | Rien n'est écrit (la semaine d'avant n'est pas écrasée) ; l'app le signale. |
- L'onglet **Checkins** (questionnaire de la semaine) reste à remplir à la main. Les photos du bilan s'envoient depuis l'app (Suivi → Bilan → « Envoyer les photos au coach », via WhatsApp ou Messages).

Mise en route :

1. Dans l'app, **Profil → Google Sheets** : colle le lien du sheet du coach (il doit te l'avoir partagé en modification).
2. Guide → **Copier le script** : il contient déjà ton jeton et ce lien. Colle-le dans Apps Script, déploie (voir 3).
3. **Importer le programme du coach** : les séances (Upper A = lundi, Lower A = mardi, Upper B = jeudi, Lower B = vendredi) sont créées avec les noms exacts, les séries, reps et RIR de la semaine en cours ; toutes les semaines déjà remplies deviennent ton historique (colonne « Précédent », courbes) ; les objectifs de l'onglet Nutrition remplacent les tiens (jour ON / jour off, 15 000 pas).
4. Chaque jour : pesée, **Ressenti du jour** (sommeil, énergie, motivation, satiété, digestion, eau, note), diète, séance. Tout part tout seul.

La fonction `diagnosticCoach()` (à lancer depuis l'éditeur Apps Script) affiche ce que le script a repéré : ligne du jour, numéro de semaine, blocs et jours de l'onglet Entraînement.

---

## Développement

```bash
cd forge
npm install
npm run dev        # serveur local
npm test           # tests : calculs, scan, import du programme, script Apps Script sur une réplique du sheet du coach
npm run typecheck
npm run build      # sortie dans dist/
```

- React 19 + TypeScript + Vite 8, `vite-plugin-pwa` (hors ligne), Zustand + IndexedDB (`idb-keyval`).
- Scan : `BarcodeDetector` natif, sinon `barcode-detector` (ZXing en WebAssembly, servi par l'app).
- Aliments du commerce : [Open Food Facts](https://world.openfoodfacts.org) (base libre). Aliments génériques : valeurs moyennes type Ciqual, pour 100 g.
- `scripts/render-icons.mjs` régénère les icônes à partir de `public/favicon.svg`.

## Limites connues

- Le bip de fin de repos ne sonne que si l'app est ouverte (l'écran reste allumé pendant la séance). Sur iPhone, la vibration demande iOS 18+.
- La recherche Open Food Facts et le scan demandent du réseau ; la base intégrée, elle, marche hors ligne.
- Les photos de bilan restent sur le téléphone (incluses dans les données locales, pas dans l'export JSON).
