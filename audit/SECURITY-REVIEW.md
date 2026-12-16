# AntiGaspi Chile — Revue de sécurité du 16 décembre 2026

## Périmètre et limites

Audit du dépôt GitHub sur `develop/security`, à partir du commit `a94d536c128cc7207b527beb52fcb6b7daf505b8` (même commit que `main` au début). Les cinq fichiers racine présents et les 20 blobs texte distincts des 22 commits accessibles ont été examinés pour les clés reconnaissables : clé Supabase secrète, JWT, clé privée, jetons GitHub, clé AWS et affectations de secrets évidentes. Aucune correspondance secrète détectée par ces motifs ; cela ne prouve pas l'absence absolue de secrets, ni la sécurité du dépôt public. La clé publishable Supabase est volontairement publique. Les protections doivent résider dans RLS et les fonctions serveur, non dans JavaScript.

Aucun accès à la base Supabase active, aux fonctions Edge ou au compte Transbank n'a été utilisé. Aucun paiement, changement de données, déploiement ou fusion. Les secrets, les données personnelles et les exports réels de production ne doivent jamais être ajoutés à ce dépôt public. Le SDK Supabase reste chargé depuis le CDN via HTTPS à la version 2.120.1 (version officielle du 15/12/2026) ; une distribution locale vérifiée ou une empreinte SRI contrôlée reste à préparer. Les tests de parcours utilisent un substitut du SDK et du DOM, pas un navigateur réel ni le vrai CDN.

## Corrections sur la branche

| Gravité / priorité | Constat | Correction et limite |
|---|---|---|
| Haute | Ancienne page de test appelant directement webpay-create sans identifiant de commande | Remplacement par un lien vers le parcours de réservation. Le serveur doit aussi refuser les requêtes sans commande, indépendamment du navigateur. |
| Haute | Copie de l'application pouvant redevenir obsolète | Remplacement par une page sans scripts menant au parcours canonique. |
| Haute | SDK flottant et exécution de scripts intégrés | Version SDK fixe, JS/CSS séparés, CSP restrictive sans unsafe-inline/unsafe-eval, blocage des objets et du changement de base URL, referrer no-referrer. Les en-têtes HTTP anti-framing et SRI restent à configurer chez l'hébergeur ; frame-ancestors ne peut pas être imposé par une balise meta. |
| Haute | Consultation du paiement fondée uniquement sur RLS et l'ID | Filtre relationnel explicite sur le propriétaire de la commande, vérification du montant, de l'ID et de la cohérence paiement/commande ; refus d'afficher un succès non cohérent. RLS obligatoire. |
| Haute | Réponse de paiement partiellement validée et requête redirigeable | Contrôle strict de la commande, du montant CLP entier, de l'état et du mode TEST, de l'identifiant paiement, du jeton et de l'origine HTTPS Webpay TEST. Requête sans redirection automatique, sans cache et avec délai d'attente ; aucun nouvel essai automatique. La fonction Edge doit garantir l'idempotence et le contrôle serveur du montant. |
| Moyenne | Données privées potentiellement affichées après changement de session | Effacement lors de changement d'utilisateur, gardes de session sur les opérations privées asynchrones et sur la redirection de paiement, effacement du résultat à la déconnexion. |
| Moyenne | Mauvaise distinction entre erreurs techniques et messages utilisateur | Messages génériques pour les erreurs SDK/réseau et statut non vérifié ; consultation explicite des commandes avant de répéter une opération incertaine. |

## Tests locaux et protection GitHub

- 17 tests Node.js réussis sur 17 : validation des réponses et montants, URL Webpay, droits/propriétaire simulés, paiement déjà engagé, double clic, changement de session pendant la requête, résultat incohérent, timeout, CSP et pages historiques. Les trois scripts JavaScript passent `node --check`. Utiliser `node --test tests/*.test.cjs` pour reproduire.
- Chromium n'a pas démarré dans l'environnement de test (exécutable manquant) ; aucun test de rendu ou de redirection réelle ne peut être revendiqué.
- Les tests sont locaux, sans demandes au projet Supabase ni à Transbank. Aucun workflow CI n'est présent dans l'arborescence initiale ; aucun statut CI n'est revendiqué.
- GitHub a indiqué que `main` n'était pas protégée et n'a retourné aucun ruleset. Recommandation : protéger la branche principale et imposer les vérifications avant fusion. Aucun paramètre de dépôt ou de branche n'est modifié par cet audit.

## Contrôles à terminer avant de fusionner/déployer

Le fichier `supabase-read-only.sql` est une **proposition de diagnostic en lecture seule**, non exécutée ; il ne s'agit pas d'une migration. Ne pas le publier avec des résultats contenant des données privées. Vérifier séparément les fonctions Edge réelles et les sources des fonctions SQL, sans secrets.

- RLS et droits effectifs : le client A ne lit/ne modifie pas les données du client B ; commerçant A ne modifie pas les commerces/offres du commerçant B ; le rôle client/commerçant ne peut pas être modifié arbitrairement ; seul le personnel autorisé active les commerces. Les rôles anon/authenticated ne peuvent pas écrire directement les statuts de paiement, les montants de commande ou les champs sensibles. Vérifier également que les clients ne peuvent pas lire les jetons et identifiants de transaction sensibles.
- `reserve_offer`, `cancel_order`, `expire_orders`, `prepare_payment`, `confirm_payment`, `reject_payment` : vérifier les permissions EXECUTE, le contexte SECURITY DEFINER/search_path, les verrous et la transaction atomique. Les callbacks ne doivent jamais marquer payé sur la seule foi d'un paramètre client. Tester deux demandes concurrentes, tentative d'annulation ou d'expiration pendant un paiement, approbation répétée, stock restauré une seule fois, réservation du dernier pack.
- `webpay-create` : authentifier l'utilisateur côté serveur, vérifier rôle/commande/propriété/état/date/stock réservé, calculer montant depuis la base, refuser toute commande absente, payer en TEST uniquement. Confirmer la compatibilité des nouvelles requêtes relationnelles PostgREST (clés étrangères payments.order_id et orders.customer_id, droits des colonnes associées).
- `webpay-return` et rapprochement : contrôler le statut auprès de Transbank, faire correspondre jeton, montant, ordre et session, vérifier la transition et traiter les retours répétés sans double validation. Vérifier le traitement des paiements TEST pendants/expirés ; ne jamais les approuver ou rejeter en masse sans preuve. Protéger le secret du job cron, vérifier les statuts/runs sans afficher les secrets.
- Tester sur Android en HTTPS : inscription, connexion, réservation, dernière unité, annulation, paiement accepté/refusé, abandon, retour Webpay, reprise après changement de session, chronologie de retrait, et tests multi-comptes. Vérifier que la CSP autorise les redirections TEST réellement nécessaires.
- Configuration hébergeur : HTTPS, en-tête CSP incluant `frame-ancestors 'none'`, anti-clickjacking, X-Content-Type-Options, Cache-Control adapté aux résultats de paiement, et redirections Auth autorisées exactement.
- Avant mise en production : vérifier tous ces points et obtenir la validation de Joseph. Ne pas passer Webpay en production avec des tests bloquants ou un statut de paiement indéterminé.

## Références

- Supabase: https://supabase.com/docs/guides/database/secure-data
- Supabase: https://supabase.com/docs/guides/getting-started/api-keys
- SDK: https://github.com/supabase/supabase-js/releases/tag/v2.120.1
- CSP: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy
