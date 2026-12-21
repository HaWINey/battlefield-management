-- Étape « Soumission à faire » au tableau des leads (L'admin, 2026-11-24) : visite faite, soumission à préparer.
-- ADDITIF seulement. Retour : impossible de retirer une valeur d'enum sans recréer le type ; remettre d'abord
-- les leads de cette étape ailleurs (UPDATE "Lead" SET stage = 'RDV_BOOKE' WHERE stage = 'SOUMISSION_A_FAIRE').

ALTER TYPE "LeadStage" ADD VALUE 'SOUMISSION_A_FAIRE' AFTER 'RDV_BOOKE';

-- Libellés Conversions API : MÊME table que ETAPES_CAPI (lib/marketing/capi-crm.ts, test qui compare).
CREATE OR REPLACE FUNCTION public.meta_capi_nom_etape(etape text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE etape
    WHEN 'NOUVEAU'    THEN 'Lead'
    WHEN 'CONTACTE'   THEN 'Contacte'
    WHEN 'APPEL_SANS_REPONSE' THEN 'Appel_sans_reponse'
    WHEN 'RDV_BOOKE'  THEN 'RDV_booke'
    WHEN 'SOUMISSION_A_FAIRE' THEN 'Soumission_a_faire'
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
