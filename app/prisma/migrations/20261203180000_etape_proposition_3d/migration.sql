-- Étape « Proposition 3D + matériaux » (L'admin, 2026-12-03) : plan 3D et matériaux proposés, on attend les choix du client.
-- ADDITIF seulement. Retour : impossible de retirer une valeur d'enum sans recréer le type ; remettre d'abord
-- les leads de cette étape ailleurs (UPDATE "Lead" SET stage = 'SOUMISSION_A_FAIRE' WHERE stage = 'PROPOSITION_3D').

ALTER TYPE "LeadStage" ADD VALUE 'PROPOSITION_3D' AFTER 'SOUMISSION_A_FAIRE';

-- Libellés Conversions API : MÊME table que ETAPES_CAPI (lib/marketing/capi-crm.ts, test qui compare).
CREATE OR REPLACE FUNCTION public.meta_capi_nom_etape(etape text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE etape
    WHEN 'NOUVEAU'    THEN 'Lead'
    WHEN 'CONTACTE'   THEN 'Contacte'
    WHEN 'APPEL_SANS_REPONSE' THEN 'Appel_sans_reponse'
    WHEN 'RDV_BOOKE'  THEN 'RDV_booke'
    WHEN 'SOUMISSION_A_FAIRE' THEN 'Soumission_a_faire'
    WHEN 'PROPOSITION_3D' THEN 'Proposition_3D'
    WHEN 'SOUMISSION' THEN 'Soumission'
    WHEN 'CORRECTION_SOUMISSION' THEN 'Correction_soumission'
    WHEN 'EN_ATTENTE' THEN 'En_attente'
    WHEN 'PAS_SUR'    THEN 'Pas_sur'
    WHEN 'PLUS_TARD'  THEN 'Plus_tard'
    WHEN 'A_RELANCER' THEN 'A_relancer'
    WHEN 'GAGNE'      THEN 'Gagne'
    WHEN 'EN_COURS'   THEN 'En_cours'
    WHEN 'FINI'       THEN 'Fini'
    WHEN 'PERDU'      THEN 'Perdu'
    ELSE NULL END
$$;
