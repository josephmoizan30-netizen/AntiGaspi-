# Dernier audit de sécurité — 17 décembre 2026

Mode TEST exclusivement. Branche develop/security; main inchangée. Aucun paiement modifié.

## État vérifié
- Les cinq tables publiques sont protégées par RLS. Les fonctions sensibles de paiement et d'expiration ne sont pas exécutables par anon/authenticated; les droits directs sur orders, payments et le rôle de profiles ne permettent pas de changer les états de paiement ni d'augmenter ses privilèges.
- Le dernier retrait réel a été validé par le commerçant autorisé, commande collected, code consommé. Les trois paiements approved sont inchangés.
- Les fonctions reserve_offer et cancel_order sont authentifiées, avec contrôles d'identité, propriété/statut, quantité, stock et paiement actif. Elles restent cependant SECURITY DEFINER dans le schéma public, d'où deux avertissements.
- RLS sans politique sur la table privée de codes est intentionnel : aucune lecture ou écriture directe des comptes clients et commerçants.
- La protection contre les mots de passe compromis requiert Supabase Pro ou supérieur : [documentation](https://supabase.com/docs/guides/auth/password-security). Aucun changement de forfait sans décision explicite.

## Correction proposée
Le brouillon private-order-functions.sql déplace les deux fonctions existantes (même corps et propriétaire) dans un schéma privé, non exposé par l'API, et conserve les mêmes signatures RPC publiques sous SECURITY INVOKER. Les privilèges authenticated et service_role existants sont préservés; anon reste interdit. Il faut vérifier que ce schéma n'est pas ajouté aux schémas exposés, puis demander l'autorisation explicite avant application au projet TEST. Aucun DML ni changement de paiement dans la migration.

Les tests en PostgreSQL 17 jetable reprennent les corps actuels et vérifient les accès, la réservation, le stock, la propriété, la protection des paiements et les annulations répétées. Les tests sont simulés sur une base distincte; après autorisation et migration, refaire les contrôles sur Supabase dans une transaction annulée.

## Déploiement autorisé et vérifié — 17 décembre 2026

- Autorisation explicite reçue pour la migration TEST et aucun frais. GitHub Actions (tests isolés, y compris PostgreSQL 17) réussi : run 50094939077.
- Migration Supabase `20261217155844_private_order_functions_test` appliquée. Les deux RPC publiques ont été vérifiées SECURITY INVOKER; les fonctions d'origine sont privées, les accès anon sont interdits.
- Test transactionnel réel et annulé : réservation de deux paniers, refus commerçant/quantité nulle/survente, refus d'annuler la commande d'autrui, annulation autorisée et restauration de stock, refus d'annulation répétée et d'une ancienne commande retirée. L'offre temporaire et la commande de test ne persistent pas. Aucun paiement n'a été créé ni modifié.
- Vérification après rollback : trois paiements approuvés inchangés par empreinte de toutes leurs lignes, commande de retrait toujours collected, zéro offre temporaire. main inchangée.
- Advisors : disparition des deux avertissements SECURITY DEFINER publics. Restent une information volontaire sur RLS de la table privée des codes et l'avertissement relatif aux mots de passe compromis (option Pro non activée).
- Ce contrôle ne constitue pas un audit exhaustif de production. Le test en navigateur avec une nouvelle réservation et annulation peut compléter la validation des wrappers RPC sur le site public.
