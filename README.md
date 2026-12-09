# Gestion de Compte Courant — Calcul des Intérêts & Agios (DT)

Application web moderne et responsive dédiée à la gestion multi-clients de comptes courants bancaires en **Dinar Tunisien (DT, affichage au millime près — 3 décimales)**, conçue conformément aux règles du cours de mathématiques financières (*CH01-Finance*).

**Application en ligne :** https://projetfinance07.vercel.app

---

## Fonctionnalités principales

- **Gestion multi-clients** : création, modification, sélection et suppression de fiches clients depuis la barre latérale.
- **Saisie des opérations au format strict `jj/mm/aaaa`** : ajout rapide d'opérations (Crédit ou Débit) avec calcul automatique de la date de valeur et possibilité de clôture / arrêté de compte à la date souhaitée.
- **Taux débiteur fixe ou variable (TMM mensuel + marge)** : découpage automatique aux fins de mois civils en mode taux variable.
- **Échelle d'intérêts et Ticket d'Agios en temps réel** : recalcul instantané du solde brut, des nombres débiteurs/créditeurs, des commissions, de la TVA, du coût réel du découvert et du solde net final.
- **Export professionnel** : téléchargement du relevé complet au format **CSV** et impression propre / export **PDF**.

---

## Règles financières implémentées

1. **Méthode hambourgeoise & Méthode des nombres (base commerciale 360 jours)**
   - Classement chronologique des mouvements par **date de valeur** à partir du solde initial.
   - Décompte exact des jours calendaires $n$ entre deux dates de valeur (jour de départ inclus, jour d'arrivée exclu), jusqu'à la date d'arrêté (ou la date du jour pour un arrêté provisoire).
   - Calcul des nombres :
     $$N = \frac{|\text{Solde}| \times n}{100}$$
   - Calcul des intérêts débiteurs et créditeurs sur base **360 jours** :
     $$I = \frac{\sum N \times i}{360}$$

2. **Dates de valeur automatiques**
   - Solde initial : date de valeur égale à la date d'opération.
   - Opération de **Crédit** : $\text{Date d'opération} + j$ jours de banque.
   - Opération de **Débit** : $\text{Date d'opération} - j$ jours de banque.
   - Nombre de jours de banque paramétrable par client (1 jour par défaut).

3. **Commissions, TVA et Agios TTC**
   - **CPFD (Commission du Plus Fort Découvert)** : calculée sur la **somme des plus forts découverts de chaque mois civil** de la période.
   - **Commission de mouvement** : appliquée sur le **total des mouvements débiteurs** de la période.
   - **TVA (18 %)** : appliquée **uniquement sur la commission de mouvement** (conformément au cours ; la CPFD et les intérêts débiteurs ne sont pas soumis à la TVA).
   - **Total Agios TTC** : $\text{Intérêts débiteurs} + \text{CPFD} + \text{Commission de mouvement} + \text{TVA (18 \% sur comm. de mouvement)}$.
   - **Coût réel du découvert ($T_r$)** : calculé sur **365 jours** (année civile) :
     $$T_r = \frac{\text{Total Agios TTC} \times 365}{\sum N_{\text{déb}}}$$
   - **Solde Net Final** : $\text{Solde Brut} + \text{Intérêts Créditeurs} - \text{Total Agios TTC}$.

---

## Espace utilisateur & Sauvegarde Cloud (Supabase)

- **Authentification sécurisée** : connexion et création de compte par **Adresse e-mail / Mot de passe** via Supabase Auth.
- **Sauvegarde cloud automatique** : chaque utilisateur dispose de son propre espace isolé dans la table `public.user_workspaces` protégée par **Row Level Security (RLS)** (`auth.uid() = user_id`).
- **Synchronisation multi-appareils** : toute modification est enregistrée automatiquement dans le cloud (indicateur `Synchronisé` / `Enregistrement...` en haut de l'écran), permettant de retrouver ses clients et opérations sur PC et mobile.

---

## Stack technique

- **Frontend** : React, TypeScript, Vite, Tailwind CSS, Lucide React
- **Backend / Base de données** : Supabase (Auth + PostgreSQL + RLS)
- **Déploiement** : Vercel

---

## Lancer le projet en local

### 1. Cloner le dépôt
```bash
git clone https://github.com/jihedbelghali-web/finance-interets-app.git
cd finance-interets-app
```

### 2. Installer les dépendances
```bash
npm install
```

### 3. Configurer les variables d'environnement
Copiez le fichier `.env.example` vers `.env` et renseignez vos clés Supabase :
```bash
cp .env.example .env
```
Variables requises dans `.env` :
```env
VITE_SUPABASE_URL=https://<votre-projet>.supabase.co
VITE_SUPABASE_ANON_KEY=<votre-cle-publique-anon>
```

### 4. Démarrer le serveur de développement
```bash
npm run dev
```
L'application sera accessible sur `http://localhost:5173`.

### 5. Compiler pour la production
```bash
npm run build
```
