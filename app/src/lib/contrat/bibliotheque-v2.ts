// FICHIER GÉNÉRÉ — ne pas éditer. Source : docs/contrat/bibliotheque-clauses-v2.md
// Régénérer : python3 docs/contrat/generer-bibliotheque.py 2
import type { ClauseModele } from "./types";

export const VERSION_BIBLIOTHEQUE_V2 = 2;

/** Position de la section GARANTIE (générée depuis les lignes de garantie) parmi les clauses. */
export const ORDRE_GARANTIE_V2 = 595;

export const CLAUSES_V2: ClauseModele[] = [
  {
    "code": "ENTETE",
    "section": "EN-TÊTE",
    "ordre": 10,
    "titre": null,
    "corpsMarkdown": "CONTRAT D'ENTREPRISE — EXEMPLE CONSTRUCTION (QUÉBEC)\n{{entreprise.nomCommercial}} — {{entreprise.raisonSociale}}\nLicence RBQ : {{entreprise.licenceRbq}} · NEQ : {{entreprise.neq}}\n{{entreprise.adresseComplete}} · {{entreprise.telephone}} · {{entreprise.courriel}} · {{entreprise.siteWeb}}\nTerrassement · Excavation · Pavage · Aménagement paysager · Rénovation · Construction neuve",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ENTETE"
  },
  {
    "code": "IDENTIFICATION",
    "section": "EN-TÊTE",
    "ordre": 20,
    "titre": null,
    "corpsMarkdown": "Entrepreneur : {{entreprise.raisonSociale}}, faisant affaire sous le nom de {{entreprise.nomCommercial}} (« l'Entrepreneur »)\nClient(s) : {{client.noms}} (« le Client »)\nAdresse du Client : {{client.adresseComplete}}\nTéléphone / courriel du Client : {{client.telephone}} / {{client.courriel}}\nAdresse des travaux : {{travaux.adresseComplete}}\nType de travaux : {{travaux.typesCoches}}\nSoumission de référence n° : {{soumission.numero}} (jointe et faisant partie du présent contrat)\nPrix forfaitaire (avant taxes) : {{soumission.sousTotal}} $ + TPS + TVQ\nAcompte : {{soumission.acompte}} $\nDate de début prévue : {{dates.debutPrevue}}\nDate de fin prévue : {{dates.finPrevue}}",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TABLEAU"
  },
  {
    "code": "ENTENTE_INTEGRALE",
    "section": "ENTENTE INTÉGRALE",
    "ordre": 30,
    "titre": null,
    "corpsMarkdown": "Le présent contrat, ainsi que la soumission de référence et tout avenant (ordre de changement) écrit et signé, constitue l'entente intégrale entre le Client et EXEMPLE CONSTRUCTION (« l'Entrepreneur »). Les discussions, courriels, messages textes, conversations sur le chantier, croquis ou déclarations verbales antérieurs qui ne sont pas expressément inscrits au présent contrat n'en font pas partie et ne lient pas les parties. Le Client reconnaît ne s'être fié à aucune promesse ou déclaration verbale pour conclure le présent contrat. Tout travail additionnel, toute modification ou tout engagement doit être consigné par écrit et signé par les deux parties pour être valide. Si le Client estime qu'un élément est manquant, il doit demander les corrections avant de signer.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "LOIS_APPLICABLES",
    "section": "LOIS APPLICABLES ET COMPÉTENCE",
    "ordre": 40,
    "titre": null,
    "corpsMarkdown": "Le présent contrat est régi et interprété conformément aux lois de la province de Québec, notamment le Code civil du Québec et, lorsqu'elle s'applique, la Loi sur la protection du consommateur, ainsi qu'aux lois fédérales du Canada qui y sont applicables. Sous réserve des droits que la loi accorde au consommateur, tout litige relève des tribunaux compétents du district judiciaire de Québec.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "TITRES",
    "section": "TITRES",
    "ordre": 50,
    "titre": null,
    "corpsMarkdown": "Les titres et intitulés de sections ne sont insérés qu'à titre de référence et ne servent pas à interpréter, définir ou limiter la portée ou l'intention d'une disposition du présent contrat.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "CG_SIGNATURE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 60,
    "titre": null,
    "corpsMarkdown": "Le présent contrat doit être signé par le Client et par l'Entrepreneur.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_ACCEPTATION",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 70,
    "titre": null,
    "corpsMarkdown": "En signant, le Client accepte toutes les conditions contenues au présent contrat et à la soumission.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_NON_DECRIT",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 80,
    "titre": null,
    "corpsMarkdown": "Ce qui n'est pas expressément prévu à la description écrite des travaux n'est pas inclus.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_REFAIRE_DEMANDE_CLIENT",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 90,
    "titre": null,
    "corpsMarkdown": "Si des éléments doivent être retirés, remplacés ou refaits à la demande du Client après leur installation (et non en raison d'une erreur de l'Entrepreneur), des frais additionnels s'appliquent.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_NETTOYAGE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 100,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur fera des efforts raisonnables pour garder le chantier ordonné et effectuer un nettoyage quotidien.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_DATES",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 110,
    "titre": null,
    "corpsMarkdown": "Les dates de début et de fin prévues ne sont pas garanties et dépendent de la météo, des conditions du chantier, de la productivité et de la disponibilité des matériaux.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_ENTRETIEN",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 120,
    "titre": null,
    "corpsMarkdown": "Une fois les travaux terminés, tout l'entretien {{entretien.elements}} relève du Client.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_TOILETTE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 130,
    "titre": null,
    "corpsMarkdown": "Une toilette chimique peut être installée sur le chantier au besoin.",
    "obligatoire": false,
    "tags": [
      "LONG"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_AVENANTS",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 140,
    "titre": null,
    "corpsMarkdown": "Toute modification au contrat exige un avenant (ordre de changement) écrit et signé. Le paiement des avenants est exigible avant ou immédiatement à leur exécution.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_PERMIS",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 150,
    "titre": null,
    "corpsMarkdown": "Les permis, les frais municipaux et les approbations requises (syndicat de copropriété, association de propriétaires ou autre) sont la responsabilité du Client, sauf indication contraire.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_COPROPRIETE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 160,
    "titre": null,
    "corpsMarkdown": "Le Client confirme avoir obtenu, avant le début des travaux, toute approbation requise du syndicat de copropriété ou du propriétaire de l'immeuble, et s'engage à informer l'Entrepreneur des règles de l'immeuble applicables aux travaux (heures permises, accès, ascenseurs, protection des aires communes). Les frais ou retards découlant de ces règles ou d'un défaut d'approbation sont à la charge du Client.",
    "obligatoire": false,
    "tags": [
      "COPRO"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_ANNULATION",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 170,
    "titre": null,
    "corpsMarkdown": "Annulation et acompte : Le Client peut annuler le présent contrat et obtenir le remboursement complet de l'acompte si (a) un avis écrit d'annulation est reçu plus de 7 jours civils avant la date de début prévue et (b) aucun matériau n'a été commandé ni payé. Une fois les matériaux commandés, ou si l'annulation survient dans les 7 jours précédant la date de début prévue, l'acompte devient non remboursable. Les droits d'annulation prévus par la loi, notamment par la Loi sur la protection du consommateur, ne sont pas affectés.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_FRAIS_JURIDIQUES",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 180,
    "titre": null,
    "corpsMarkdown": "Dans toute action en justice, la partie qui obtient gain de cause a droit au remboursement de ses frais juridiques raisonnables, dans la mesure permise par la loi.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_ACOMPTE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 190,
    "titre": null,
    "corpsMarkdown": "L'acompte n'est pas remboursable une fois les travaux commencés, sauf si le projet est annulé par l'Entrepreneur. Les modalités de l'acompte sont régies par la clause « Annulation et acompte » ci-dessus.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_TIERS",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 200,
    "titre": null,
    "corpsMarkdown": "Les retards ou dommages causés par d'autres entrepreneurs ou des tiers peuvent entraîner des frais additionnels.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_SOL",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 210,
    "titre": null,
    "corpsMarkdown": "La décontamination ou le remplacement de sol non prévu à la description des travaux constitue un travail additionnel.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_DEBRIS_AUTRES",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 220,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur n'est pas responsable des débris laissés par les autres corps de métier.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_INSTALLATIONS_PRIVEES",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 230,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur n'est pas responsable des systèmes d'irrigation existants ni des autres installations privées, lesquelles doivent être clairement identifiées par le Client avant le début des travaux. Les installations privées comprennent notamment : conduites d'irrigation, clôtures invisibles pour animaux, filage d'éclairage paysager, lignes électriques privées, conduites privées de gaz ou de propane, conduites d'alimentation en eau, composantes de fosse septique et de champ d'épuration, drains et tuyaux de drainage (incluant drains français), raccordements de gouttières, câbles de communication ou de données, ainsi que toute autre installation souterraine ou de surface installée de façon privée et non localisée ou marquée par les fournisseurs de services publics.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_LIMITES_PROPRIETE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 240,
    "titre": null,
    "corpsMarkdown": "Le Client est responsable d'identifier et de confirmer toutes les limites de sa propriété. Exemple Construction n'est pas responsable des coûts découlant des renseignements sur les limites de propriété fournis par le Client.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "LOC_INFO_EXCAVATION",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 250,
    "titre": "Localisation des infrastructures souterraines",
    "corpsMarkdown": "Le Client est seul responsable de faire une demande de localisation auprès d'Info-Excavation avant le début de toute excavation ou de tout remaniement du sol.\nLes localisations d'Info-Excavation visent uniquement les infrastructures de ses membres (réseaux publics) et n'incluent pas les installations privées.\nLe Client est responsable d'identifier et de marquer clairement toutes les installations privées sur sa propriété avant le début des travaux.\nL'ENTREPRENEUR ne peut être tenue responsable des dommages causés aux infrastructures non marquées, mal marquées ou non couvertes par les localisations d'Info-Excavation.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "SOUS_SECTION"
  },
  {
    "code": "CG_INGENIERIE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 260,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur n'est pas responsable des défaillances d'ingénierie, sauf si elles résultent d'une installation inadéquate de sa part.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_DANGER",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 270,
    "titre": null,
    "corpsMarkdown": "Un chantier de construction est dangereux par nature ; le Client y accède à ses propres risques.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_CODE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 280,
    "titre": null,
    "corpsMarkdown": "Les travaux seront exécutés de façon professionnelle, conformément au Code de construction du Québec et aux règlements municipaux applicables en matière résidentielle.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_HEURES",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 290,
    "titre": null,
    "corpsMarkdown": "Les heures normales de travail sont de 7 h à 20 h, du lundi au vendredi.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_INSPECTION_FINALE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 300,
    "titre": null,
    "corpsMarkdown": "Une inspection finale conjointe confirmera l'achèvement des travaux prévus au contrat.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_FRAIS_ADMIN",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 310,
    "titre": null,
    "corpsMarkdown": "Les avenants de plus de 3 000 $ entraînent des frais administratifs de 500 $, en plus de la main-d'œuvre, des matériaux et des coûts de démolition.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_BETON_ASPHALTE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 320,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur n'est pas responsable des dommages au béton ou à l'asphalte existant utilisé pour l'accès au chantier ou l'entreposage.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_GAZON",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 330,
    "titre": null,
    "corpsMarkdown": "Les dommages au gazon causés par le transport des matériaux seront réparés avec de la terre et de la semence ; l'arrosage relève du Client.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_PHOTO_MARKETING",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 340,
    "titre": null,
    "corpsMarkdown": "À moins d'une opposition écrite, l'Entrepreneur peut photographier ou filmer le chantier à des fins de marketing.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_POROSITE_PAVE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 350,
    "titre": null,
    "corpsMarkdown": "Les matériaux de pavé, de pierre et de maçonnerie sont poreux et peuvent tacher ou présenter de l'efflorescence ; il ne s'agit pas d'un défaut et cela n'est pas couvert par la garantie.",
    "obligatoire": false,
    "tags": [
      "PAVE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_MATERIAUX_NATURELS",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 360,
    "titre": null,
    "corpsMarkdown": "Les variations naturelles de teinte, de veinage et de texture du bois, de la pierre, de la céramique et des autres matériaux naturels ne constituent pas un défaut.",
    "obligatoire": false,
    "tags": [
      "PAVE",
      "BOIS_EXT",
      "RENO"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_AUTORISATION_PHOTO",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 370,
    "titre": null,
    "corpsMarkdown": "Autorisation photo et vidéo : Le Client autorise Exemple Construction à photographier et à filmer la propriété avant, pendant et après le projet, et à publier ces photos et vidéos (avant, pendant et après les travaux) sur ses réseaux sociaux (notamment Facebook, Instagram et TikTok), sur son site Web, dans ses publicités et dans tout autre contenu promotionnel. Aucun renseignement personnel permettant d'identifier le Client, comme son nom ou l'adresse exacte de la propriété, ne sera publié sans son consentement.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_PANCARTE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 380,
    "titre": null,
    "corpsMarkdown": "Pancarte publicitaire : Le Client autorise Exemple Construction à installer une pancarte publicitaire de Exemple Construction sur le terrain de la propriété, à un endroit visible de la rue, à compter du début des travaux et jusqu'à 30 jours après leur fin. La pancarte est fournie, installée et retirée par Exemple Construction, sans frais pour le Client et sans endommager le terrain.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "CG_ETANCHEITE",
    "section": "CONDITIONS GÉNÉRALES",
    "ordre": 390,
    "titre": null,
    "corpsMarkdown": "Exclusion relative à l'étanchéité : Sauf si elle est expressément incluse dans la description des travaux, Exemple Construction ne garantit pas l'imperméabilisation ou l'étanchéité à l'eau d'une structure, d'une surface ou d'une propriété. L'Entrepreneur ne peut être tenu responsable des infiltrations d'eau existantes ou futures, des problèmes de drainage ni des conditions liées à l'étanchéité.",
    "obligatoire": false,
    "tags": [
      "ETANCH_EXCL"
    ],
    "forme": "ARTICLE"
  },
  {
    "code": "MESURES",
    "section": "MESURES, PERTES ET ARRONDISSEMENT",
    "ordre": 400,
    "titre": null,
    "corpsMarkdown": "Toutes les superficies et quantités sont des estimations aux fins de l'établissement du prix. Le prix est forfaitaire et non au pied carré. Il inclut les pertes, les coupes et les exigences de disposition. Les écarts mineurs ne donnent lieu à aucun crédit ni remboursement. Aucun remboursement ni crédit n'est accordé pour des matériaux non utilisés ou des quantités réduites, puisque les matériaux doivent souvent être commandés par palettes ou rangées complètes, peu importe la superficie finale installée.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "MATERIAUX",
    "section": "MATÉRIAUX",
    "ordre": 410,
    "titre": null,
    "corpsMarkdown": "1. Les matériaux peuvent être livrés à différents moments au cours du projet.\n2. Les matériaux additionnels requis au-delà de la description des travaux seront facturés en conséquence.\n3. Les matériaux excédentaires ou non utilisés demeurent la propriété de l'Entrepreneur. Le Client ne paie que les matériaux établis selon la conception convenue et les quantités estimées, et non les palettes ou rangées complètes qui peuvent être nécessaires à la commande.\n4. Les retours demandés par le Client sont assujettis à des frais de remise en stock et de main-d'œuvre.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "PAIEMENTS",
    "section": "PAIEMENTS ET RETARDS DE PAIEMENT",
    "ordre": 420,
    "titre": null,
    "corpsMarkdown": "1. Les prix soumis sont valides {{soumission.validite}}.\n2. Modes de paiement acceptés : argent comptant, virement Interac, chèque.\n3. Le paiement final est exigible à l'achèvement des travaux initialement prévus, à l'exclusion des travaux sous garantie et des avenants.\n4. Tout montant impayé 14 jours après la date d'échéance porte intérêt au taux de 2 % par mois (24 % par année).\n5. L'Entrepreneur peut suspendre les travaux en cas de non-paiement.\n6. Tous les prix sont avant taxes ; la TPS et la TVQ s'ajoutent.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "TM_DEFINITION",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 430,
    "titre": "Définition de la facturation en temps et matériel",
    "corpsMarkdown": "La facturation en temps et matériel débute au moment où les travaux sont interrompus ou modifiés en raison d'une condition imprévue et se poursuit jusqu'à ce que le chantier soit remis dans un état permettant de reprendre les travaux initialement prévus.\nLe temps facturable comprend notamment :\n- La main-d'œuvre et la supervision\n- L'utilisation et l'attente de la machinerie\n- Le chargement, le transport et la disposition\n- Le temps de déplacement vers les sites de disposition ou les fournisseurs et à partir de ceux-ci\n- L'installation et le nettoyage du chantier liés aux travaux additionnels\nTous les travaux en temps et matériel sont facturés par tranches minimales d'une (1) heure et sont assujettis aux frais minimaux de machinerie ou de disposition indiqués.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "IMPREVUS_INTRO",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 440,
    "titre": null,
    "corpsMarkdown": "Le présent contrat est fondé uniquement sur les conditions visibles. Les conditions souterraines, dissimulées ou cachées sont exclues.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "IMPREVUS_EXT",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 450,
    "titre": null,
    "corpsMarkdown": "Terrassement et excavation — Les éléments imprévus comprennent notamment : roc et blocs de roche, grosses pierres, racines d'arbres, souches, béton enfoui, dalles de béton, anciennes semelles, asphalte, débris de brique, débris de construction, bordures paysagères enfouies, géotextiles ou grilles installés par d'autres, drains ou tuyaux souterrains, raccordements de gouttières, fils ou câbles abandonnés, conduites d'irrigation, clôtures invisibles, conduites de propane ou de gaz, fosses septiques et leurs composantes, citernes, puits, puits secs, puisards, anciens réservoirs ou objets enfouis inconnus, sources d'eau souterraine, sols inadéquats ou contaminés, argile excessive, sols organiques ou terre végétale là où une fondation structurale est requise.",
    "obligatoire": false,
    "tags": [
      "EXT"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "IMPREVUS_RENO",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 460,
    "titre": null,
    "corpsMarkdown": "Rénovation — Les éléments imprévus comprennent notamment : amiante, vermiculite ou autres matières dangereuses ; moisissures ; pourriture ou dommages causés par l'eau ou la vermine ; charpente endommagée, sous-dimensionnée ou non conforme ; filage électrique désuet ou non conforme (incluant le filage à boutons et tubes ou en aluminium) ; plomberie, ventilation ou drainage non conformes ; murs, planchers ou plafonds hors d'équerre, hors de niveau ou hors d'aplomb ; anciens revêtements superposés.",
    "obligatoire": false,
    "tags": [
      "RENO"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "IMPREVUS_AUTRES",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 470,
    "titre": null,
    "corpsMarkdown": "Ainsi que toute autre condition dissimulée qui n'était pas visible ou raisonnablement décelable au moment de la soumission.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "IMPREVUS_AMIANTE",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 480,
    "titre": null,
    "corpsMarkdown": "La présence d'amiante ou d'autres matières dangereuses entraîne l'arrêt des travaux visés ; leur prise en charge selon les exigences applicables de la CNESST (incluant, au besoin, un sous-traitant spécialisé) est facturée en sus.",
    "obligatoire": false,
    "tags": [
      "DEMO_RENO"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "TAUX_TM",
    "section": "CONDITIONS IMPRÉVUES ET TRAVAUX ADDITIONNELS",
    "ordre": 490,
    "titre": null,
    "corpsMarkdown": "Ces travaux sont facturés comme suit :\n- Main-d'œuvre : 115 $/heure par travailleur\n- Machinerie : 100 $/heure (minimum de 4 heures)\n- Disposition / camionnage : 300 $ par voyage",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "MODIF_CONCEPTION",
    "section": "MODIFICATIONS DE CONCEPTION APRÈS LE DÉBUT DES TRAVAUX",
    "ordre": 500,
    "titre": null,
    "corpsMarkdown": "Une fois l'installation commencée, toute modification de la conception, du motif, des matériaux, de la disposition ou des niveaux demandée par le Client constitue un avenant.\nLes modifications de conception après le début des travaux peuvent exiger :\n- Le retrait et la disposition des matériaux déjà installés\n- Des matériaux additionnels ou de remplacement\n- De la main-d'œuvre additionnelle, l'utilisation de machinerie et des ajustements à l'échéancier\nLes travaux déjà réalisés conformément à la conception initiale sont considérés comme acquis et ne donnent droit à aucun crédit.\nLes modifications mineures qui ne changent pas substantiellement la portée des travaux peuvent être réalisées en temps et matériel. La main-d'œuvre liée à ces modifications — incluant le retrait, la réinstallation et l'installation de nouveaux matériaux — est facturée à 115 $ par travailleur par heure, plus le coût des matériaux additionnels, la disposition et les frais de livraison applicables.\nLes modifications majeures ou substantielles qui changent considérablement la portée, la disposition, l'emprise, les matériaux ou la méthode de construction peuvent, à la discrétion de l'Entrepreneur, exiger l'émission d'une toute nouvelle soumission ou d'un contrat révisé.\nTout avenant de modification de conception doit être approuvé par écrit et payé avant la reprise des travaux. Les modifications de conception peuvent prolonger l'échéancier.\nUne fois l'installation commencée, toute modification de conception constitue un avenant. La main-d'œuvre et les matériaux déjà installés ne sont pas crédités. La main-d'œuvre de reconception, de retrait et de remplacement est facturée à 115 $/heure par travailleur, plus les matériaux et des frais de livraison de 150 $.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "EXISTANTS_INTRO",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 510,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur ne garantit pas l'état, la conformité ou l'intégrité structurale des ouvrages, fondations, assises, charpentes ou matériaux souterrains existants qu'il n'a pas lui-même installés.\nLes travaux touchant des ouvrages existants sont fondés uniquement sur les conditions visibles au moment de la soumission. Les conditions cachées ou dissimulées ne sont pas raisonnablement décelables avant la démolition ou le retrait.\nSi, au moment du retrait ou de l'ouverture, les conditions existantes se révèlent détériorées, dangereuses, mal construites ou inadéquates pour les travaux prévus, l'Entrepreneur peut suspendre les travaux, émettre un avenant, proposer une solution de rechange ou mettre fin à la partie des travaux visée.\nExemples de telles conditions (liste non limitative) :",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "EX_FONDATION",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 520,
    "titre": null,
    "corpsMarkdown": "Le retrait de pavé-uni, de pierre ou d'aménagements adjacents à une fondation révèle des fissures, des mouvements, des infiltrations d'eau ou des défauts structuraux de la fondation",
    "obligatoire": false,
    "tags": [
      "EXT",
      "PAVE"
    ],
    "forme": "PUCE"
  },
  {
    "code": "EX_TERRASSE_BOIS",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 530,
    "titre": null,
    "corpsMarkdown": "Le retrait des planches ou du revêtement d'une terrasse révèle une charpente pourrie, sous-dimensionnée, non conforme ou structurellement déficiente qui ne peut supporter adéquatement de nouvelles planches",
    "obligatoire": false,
    "tags": [
      "BOIS_EXT"
    ],
    "forme": "PUCE"
  },
  {
    "code": "EX_ASSISES",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 540,
    "titre": null,
    "corpsMarkdown": "La découverte que des assises, dalles ou semelles existantes sont inadéquates ou défaillantes",
    "obligatoire": false,
    "tags": [
      "EXT",
      "PAVE"
    ],
    "forme": "PUCE"
  },
  {
    "code": "EX_OUVERTURE_MURS",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 550,
    "titre": null,
    "corpsMarkdown": "L'ouverture de murs, de planchers ou de plafonds révèle de la moisissure, de la pourriture, des dommages d'eau, une charpente modifiée ou affaiblie, ou des installations électriques ou de plomberie non conformes",
    "obligatoire": false,
    "tags": [
      "RENO"
    ],
    "forme": "PUCE"
  },
  {
    "code": "EX_ARMOIRES_PLANCHER",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 560,
    "titre": null,
    "corpsMarkdown": "Le retrait d'armoires, de revêtements de sol ou de céramique révèle un sous-plancher endommagé ou inadéquat",
    "obligatoire": false,
    "tags": [
      "RENO"
    ],
    "forme": "PUCE"
  },
  {
    "code": "EXISTANTS_CONCLUSION",
    "section": "OUVRAGES EXISTANTS ET CONDITIONS CACHÉES",
    "ordre": 570,
    "titre": null,
    "corpsMarkdown": "Dans de tels cas, l'Entrepreneur n'est pas responsable de la réparation de l'ouvrage existant, sauf si elle est expressément incluse par avenant écrit. Les acomptes et paiements versés à ce jour ne sont pas remboursables, puisqu'ils représentent la rémunération de la mobilisation, du temps des équipes, de la machinerie, de la planification et des travaux d'investigation déjà effectués.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "RESILIATION",
    "section": "RÉSILIATION",
    "ordre": 580,
    "titre": null,
    "corpsMarkdown": "Pour motif sérieux : L'Entrepreneur peut résilier le contrat en cas de non-paiement, d'ingérence, de refus d'approuver des avenants ou de conditions dangereuses. Tous les travaux effectués et les coûts engagés à ce jour deviennent alors immédiatement exigibles.\nPar le Client : Conformément au Code civil du Québec, le Client qui résilie unilatéralement le contrat doit payer à l'Entrepreneur les travaux exécutés, les dépenses engagées et la valeur des biens fournis, en plus de tout autre préjudice prévu par la loi.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "PROPRIETE_MATERIAUX",
    "section": "PROPRIÉTÉ DES MATÉRIAUX / NON-PAIEMENT",
    "ordre": 590,
    "titre": null,
    "corpsMarkdown": "La présente section complète, sans les remplacer, les dispositions du contrat relatives aux paiements et à l'acompte.\nDans la mesure permise par la loi, les matériaux non incorporés à l'immeuble demeurent la propriété de l'Entrepreneur jusqu'à leur paiement complet. L'Entrepreneur peut suspendre les travaux et récupérer ces matériaux lorsque la loi le permet. Rien dans le présent contrat ne constitue une renonciation à l'hypothèque légale de la construction prévue au Code civil du Québec.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "FORCE_MAJEURE",
    "section": "FORCE MAJEURE",
    "ordre": 600,
    "titre": null,
    "corpsMarkdown": "L'Entrepreneur n'est pas responsable des retards attribuables à des événements hors de son contrôle, notamment la météo ou les ruptures d'approvisionnement.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "DIVISIBILITE",
    "section": "DIVISIBILITÉ",
    "ordre": 610,
    "titre": null,
    "corpsMarkdown": "Si une disposition du présent contrat est jugée invalide, illégale ou inapplicable, elle sera modifiée dans la mesure minimale nécessaire pour la rendre valide et applicable ou, si cette modification est impossible, retranchée, sans que la validité, la légalité ou l'applicabilité des autres dispositions n'en soit affectée de quelque façon que ce soit.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  },
  {
    "code": "ACCEPTATION",
    "section": "ACCEPTATION ET SIGNATURES",
    "ordre": 620,
    "titre": null,
    "corpsMarkdown": "En signant, le Client confirme avoir lu, compris et accepté toutes les conditions du présent contrat, de la soumission de référence et des conditions de garantie, et reconnaît avoir reçu un double signé du contrat.\nSignature électronique : nom {{signature.nom}}, date et heure {{signature.date}} (heure du Québec), adresse IP {{signature.ip}}.\nPour Exemple Construction : {{entreprise.representant}}, au nom de {{entreprise.raisonSociale}}.",
    "obligatoire": true,
    "tags": [
      "BASE"
    ],
    "forme": "TEXTE"
  }
];
