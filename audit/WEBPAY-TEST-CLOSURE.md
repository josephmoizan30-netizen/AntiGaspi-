# Webpay TEST — clôture des essais abandonnés

## État vérifié le 17 décembre 2026

Le nettoyage autorisé des trois anciennes transactions de test a été effectué dans Supabase en une seule transaction. Les résultats vérifiés : 3 paiements classés rejetés localement, 3 commandes annulées, stock de l'offre inactive passé de 5 à 8, 2 paiements approuvés strictement inchangés (empreinte comparée), aucune incohérence de montants, aucune commande ni paiement en attente. À 09:50 heure du Chili la réconciliation automatique a répondu HTTP 200, TEST, 0 vérification à traiter, 0 erreur, 0 revue manuelle. Aucun débit, remboursement ou appel de clôture auprès de Transbank n'a été déclenché. L'état fournisseur observé était INITIALIZED, deux codes -2 et un code absent, donc pas un refus définitif du fournisseur.

## Correction durable préparée (non déployée)

- `supabase/functions/webpay-reconcile/index.ts` reprend la version déployée 11, en séparant la décision de rapprochement dans `policy.mjs`. Le SDK est épinglé à 2.120.1. L'intégration est strictement TEST (identifiant de commerce de test, origine HTTPS d'intégration). Ne jamais adapter cette règle à la production.
- Un paiement ne peut être classé abandonné localement que s'il possède la référence AGTEST-, est en attente de revue depuis le processus de réconciliation, a au moins 24 heures, présente des références/jeton/montant cohérents, et Transbank répond INITIALIZED avec code -2 ou absent. Une réponse réseau en erreur, un statut inconnu ou une incohérence ne déclenche pas de clôture. Le statut fournisseur AUTHORIZED/0 ou FAILED avec code non nul garde la priorité.
- Le brouillon SQL crée une RPC SECURITY INVOKER réservée à service_role, qui revalide la date, les références, la commande, le statut et les autres paiements. Elle verrouille commande puis paiement, annule atomiquement la réservation et restitue le stock une seule fois. Elle n'active jamais une offre. La raison locale et la date sont enregistrées séparément, sans prétendre à un refus Transbank. Les colonnes ne reçoivent pas de droit de lecture client supplémentaire.
- Le résultat utilisateur affiche « Pago no completado » pour un paiement non réussi, qui peut être un abandon local ou un refus fournisseur.
- Un paiement sans jeton, un cas hors des critères ou une réponse ambiguë en production restent à traiter manuellement. Il faut concevoir une politique de réconciliation et de gestion de confirmations tardives spécifique à la production avant l'activer. Ne jamais utiliser cette règle de nettoyage TEST avec de vrais paiements. La clôture locale ne change ni n'annule une transaction auprès de Transbank.

## Vérification et déploiement à valider avec Joseph

1. Les 28 tests Node.js (17 précédents + 11 nouveaux) passent avec données, SDK et Webpay simulés. Commande : `node --test tests/*.test.cjs` (Node.js 24). Aucun appel Webpay réel.
2. Le test SQL `tests/abandoned-test-payment.psql` est préparé pour une base PostgreSQL jetable et vide. Il n'a pas été exécuté : aucun serveur PostgreSQL local n'était disponible. Avant déploiement, vérifier ces assertions, les privilèges effectifs du rôle service_role et la concurrence avec confirm/expire. Ne pas exécuter le fichier de fixtures en production.
3. L'utilisateur doit valider le déploiement de la migration SQL (brouillon, pas de migration appliquée), puis de la fonction Edge en mode TEST. Vérifier la présence de la RPC et ses privilèges, puis les journaux de réconciliation et un nouveau parcours de réservation/abandon/autorisation TEST. Aucun changement de branche principale ni de fonctions actives n'a été effectué durant cette préparation.
4. En cas d'échec du déploiement Edge après création de la RPC, l'ancienne version de la réconciliation reste compatible; conserver les données locales d'audit. Ne pas effacer des colonnes contenant des traces de clôtures.

Référence fournisseur : https://proyecto-ejemplo-net.transbankdevelopers.cl/webpay-plus/commit (délai en intégration : 10 minutes d'inactivité). Le seuil 24 heures est une marge délibérée que nous avons choisie pour les essais, pas une règle de Transbank et pas une preuve d'échec définitif.
