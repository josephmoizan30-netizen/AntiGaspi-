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
