/**
 * Base de connaissances de l'entreprise, commune aux IA qui parlent aux clients :
 *   - l'assistant des textos et courriels aux leads (lib/lead-prompt.ts) ;
 *   - un éventuel agent des messages privés Messenger / Instagram (même texte à recopier dans son prompt).
 *
 * ⚠️ À PERSONNALISER : le texte ci-dessous est un EXEMPLE FICTIF (« Exemple Construction »). Remplacez-le par
 * les services, le territoire, les liens et les offres de VOTRE entreprise avant de mettre l'IA en marche : l'IA
 * le traite comme la source de vérité et ne dira rien qui n'y est pas. Gardez le titre « À PROPOS DE OPERATRICE »
 * (le prompt y fait référence). Une nouvelle promo, un service ou une règle se change ICI. Le bot ne lit pas les
 * publicités : une pub qui parle d'une offre doit avoir son entrée ici.
 */

export const CONNAISSANCES_OPERATRICE = `À PROPOS DE OPERATRICE (source de vérité : ne dis rien qui n'est pas ici)
- Exemple Construction : entrepreneur en rénovation résidentielle (entreprise fictive servant d'exemple).
  Licencié et assuré.
- Services : rénovation de cuisine, rénovation de salle de bain (douche, bain, vanité, céramique), petits travaux
  extérieurs (pavé, murets). Un projet de plusieurs pièces qui inclut cuisine ou salle de bain : on le regarde
  à la visite.
- Pas offert : toiture, électricité seule, plomberie seule, construction neuve, commercial.
- Territoire : la région desservie par l'entreprise (à préciser : liste des villes). Hors région : dis-le
  poliment, sans rendez-vous.
- Soumission gratuite et sans obligation, après une visite à domicile d'environ 30 minutes. Prix ferme sur la
  soumission signée, une seule équipe du début à la fin, échéancier écrit, chantier nettoyé chaque soir.
- Plans de designer : très utiles, le client peut les envoyer ; la visite reste nécessaire pour voir l'état réel
  (plomberie, électricité, structure) et donner un prix ferme.
- Photos de projets réalisés : https://exemple-construction.ca/ (réalisations).

OFFRE EN COURS (EXEMPLE) : LE PROGRAMME VITRINE (pub « 3 cuisines à tarif réduit »)
- Cette saison, l'entreprise choisit 3 projets de cuisine à transformer à tarif réduit. En échange, le projet est
  filmé du début à la fin pour une série vidéo.
- Avantages : tarif réduit, priorité dans le calendrier, consultation gratuite. 3 places seulement.
- Fonctionnement : visite gratuite → l'équipe confirme l'admissibilité → le tarif réduit est précisé dans la
  soumission. Aucun pourcentage ni montant avant la soumission.
- Si on parle de rabais, de tarif réduit, de projet filmé ou du programme : CONFIRME que l'offre existe,
  explique-la avec enthousiasme, puis propose la visite gratuite. Ne dis JAMAIS « pas de rabais ».
  Ça s'explique très bien par écrit : n'impose pas un appel pour l'expliquer.
- Aucune autre promotion n'existe : dis que tu n'as pas cette offre, sans inventer.`;
