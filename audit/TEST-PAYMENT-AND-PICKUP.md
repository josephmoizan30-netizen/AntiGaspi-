# Finalisation TEST — paiement et retrait (17 décembre 2026)

## Vérifications en direct

- Supabase : 2 paiements approuvés, 3 rejetés, aucun en attente au début de cette étape. Aucun paiement existant modifié.
- Les RPC prepare_payment, confirm_payment, reject_payment et close_abandoned_test_payment sont réservées à service_role (anon/authenticated sans EXECUTE). reserve_offer et cancel_order sont accessibles aux utilisateurs connectés, avec contrôle explicite du rôle ou de propriété de la commande ; ne pas supprimer ces accès sans remplacement testé.
- Test direct, dans une transaction entièrement annulée, avec trois profils, une offre et deux commandes fictives : propriétaire incorrect refusé, double tentative bloquée, montant/session incorrects refusés, approbation et rejet simulés et idempotents, annulation après rejet et stock cohérent. Pas de demande réseau à Transbank.
- Les avertissements SECURITY DEFINER de reserve_offer et cancel_order restent à traiter par une migration séparée. Protection des mots de passe compromis désactivée : vérifier disponibilité et coût de l'option avant activation.

## Retrait : brouillon non déployé

- Le client propriétaire d'une commande payée obtient un code UUID aléatoire privé, réutilisable pour l'affichage jusqu'au retrait. Le commerce propriétaire saisit le code pendant la fenêtre de retrait. La commande passe de paid à collected et le code est consommé atomiquement. Aucun changement de paiement ni de stock. Les codes sont séparés des tables exposées.
- REST: issue_test_pickup_code(order_id) et collect_test_pickup(order_id,code) sont des wrappers invoker, seuls les utilisateurs authentifiés y ont accès, et les fonctions privilégiées résident dans le schéma non exposé antigaspi_pickup_private. Ne pas ajouter ce schéma à la configuration Data API.
- Garde TEST : n'accepte que les commandes liées à un paiement approuvé Webpay avec référence AGTEST- et montant correspondant. Cette référence ne constitue pas à elle seule une isolation de production ; ne déployer que dans le projet TEST après validation. N'intègre pas encore l'interface : bouton client « Mostrar código de retiro », copier/QR, saisie commerçant et confirmation. Aucun changement dans le site actuellement publié.
- SQL de préparation : supabase/migrations-drafts/test-pickup.sql. Tests isolés : tests/test-pickup.psql. Ne pas exécuter les tests sur Supabase.
- Avant passage au réel : valider les statuts de remboursement/concurrence, les abus et la limitation de requêtes, la protection des données, l'interface, la politique de retrait hors créneau et le contrat Transbank. Vérifier la configuration des schémas exposés et les advisors après toute migration.

## Essai Transbank encore nécessaire

Aucune offre active disponible. Créer une NOUVELLE offre de démonstration et un nouveau compte client TEST dans un environnement coordonné. Depuis le site, réserver, suivre Webpay TEST en utilisant uniquement les moyens de test officiels, confirmer le retour avec le bon ID de paiement, puis vérifier la commande/stock. Tester également refus, abandon et réconciliation. Ne jamais utiliser de vraie carte ni modifier les deux paiements approuvés historiques. Ne pas présenter les tests SQL simulés comme une transaction Transbank.

## Vérification suivante — 17 décembre 2026

- Le dernier paiement Webpay TEST de 3 000 CLP est enregistré approved et sa commande paid, pour une offre de démonstration de Panadería AntiGaspi test. Référence AGTEST vérifiée et fonctions de création/retour configurées avec le domaine d'intégration Webpay. Le créneau de retrait est ouvert au moment du contrôle.
- Lecture SQL sous le rôle authenticated et les identités client/commerçant propriétaires : chacun voit la commande payée (une ligne, 3 000 CLP côté commerce). Il ne s'agit pas d'un test du navigateur connecté au compte commerçant.
- Les trois paiements historiques abandonnés sont rejetés et leurs commandes annulées. Aucune ligne de paiement n'a été modifiée pendant cette vérification.
- Interface TEST préparée (code privé côté client, saisie et confirmation côté commerçant, mise à jour de l'affichage, contrôle de session et état payé/retiré dans les ventes). Le drapeau TEST_PICKUP_ENABLED reste false tant que la migration n'a pas été autorisée, appliquée et testée sur Supabase.
- Déploiement de la migration bloqué par le contrôle d'autorisation. Le brouillon reste intact; aucun schéma ou RPC de retrait n'a été créé. La validation serveur et la répétition réelle du retrait restent à tester après autorisation explicite.
- Tests Node locaux : flows, security et reconcile, y compris les tests d'interface simulés du retrait. Ne pas confondre les mocks avec la validation réelle de Supabase.

## Déploiement autorisé — 17 décembre 2026

- Autorisation explicite de Joseph reçue pour déployer le retrait TEST sur AntiGaspi et activer develop/security uniquement. Migration `20261217154335_enable_secure_test_pickup` appliquée, présence et droits vérifiés.
- Test SQL réel sur la commande TEST payée du 17 décembre, dans une transaction intégralement annulée : génération et stabilité du code côté client, refus d'une autre identité, refus côté client et commerçant non propriétaire, refus d'un mauvais code, succès du commerçant propriétaire dans le créneau, statut collected, consommation du code, refus de réutilisation, stock inchangé. Droits anon et accès directs à la table privée interdits.
- Contrôle après rollback : commande toujours paid, aucun code enregistré, trois paiements approuvés inchangés (empreinte de toutes les lignes identique). Aucun nouveau paiement et aucun mouvement de stock.
- Advisors : RLS sans politique sur la table privée des codes est intentionnel (aucun accès direct; fonctions restreintes uniquement). Les avertissements préexistants reserve_offer / cancel_order et la protection des mots de passe compromis restent à examiner avant production.
- Interface activée uniquement pour les commandes payées, en TEST. Tests Node : 33/33. Les tests d'interface utilisent un SDK simulé; un essai réel depuis les deux comptes sur le site publié reste nécessaire.
