/* EvoBuskin - noyau de l'application
   Démarrage, réglages, connexion par PIN, navigation entre les écrans. */
const App = {
  // Réglages par défaut (modifiables dans l'écran Réglages)
  reglages: { taux: 2800, nomBoutique: 'Ma Boutique', telBoutique: '', affichage: 'USD', derniereSauvegarde: 0 },
  role: null,            // 'patron' ou 'vendeur' (null = verrouillé)
  businessId: null,      // fourni par le profil serveur, jamais par le frontend
  onglet: null,
  numeroAffichage: 0,
  ongletAvantAide: 'caisse',
  derniereActivite: Date.now(),
  invitationInstall: null,
  essaisPin: 0,
  bloquePinJusqua: 0,
  sansJeton: false,      // true = ouvert sans Internet, sans jeton serveur (envoi en attente)

  // Liste des écrans. "roles" = qui a le droit de les voir. "parent" = écran rangé dans le menu Plus.
  onglets: [
    { id: 'caisse',   titre: 'Caisse',   icone: '\u{1F6D2}', roles: ['patron', 'vendeur'], vue: () => VueCaisse },
    { id: 'stock',    titre: 'Stock',    icone: '\u{1F4E6}', roles: ['patron', 'vendeur'], vue: () => VueStock },
    { id: 'dettes',   titre: 'Dettes',   icone: '\u{1F4D2}', roles: ['patron', 'vendeur'], vue: () => VueDettes },
    { id: 'rapports', titre: 'Rapports', icone: '\u{1F4CA}', roles: ['patron'],            vue: () => VueRapports },
    { id: 'compte',   titre: 'Réglages',   icone: '\u2699\uFE0F', roles: ['vendeur'],           vue: () => VueCompte },
    { id: 'plus',     titre: 'Plus',     icone: '\u2630',    roles: ['patron'],            vue: () => VuePlus },
    { id: 'depenses', titre: 'Dépenses',  roles: ['patron'], parent: 'plus', vue: () => VueDepenses },
    { id: 'achats',   titre: 'Achats',    roles: ['patron'], parent: 'plus', vue: () => VueAchats },
    { id: 'import',   titre: 'Import',    roles: ['patron'], parent: 'plus', vue: () => VueImport },
    { id: 'audit',    titre: 'Journal',   roles: ['patron'], parent: 'plus', vue: () => VueAudit },
    { id: 'reglages', titre: 'Réglages',  roles: ['patron'], parent: 'plus', vue: () => VueReglages },
    { id: 'equipe',   titre: 'Équipe',    roles: ['patron'], parent: 'plus', vue: () => VueEquipe },
    { id: 'boutiques', titre: 'Mes boutiques', roles: ['patron'], parent: 'plus', vue: () => VueBoutiques },
    { id: 'abonnement', titre: 'Mon abonnement', roles: ['patron'], parent: 'plus', vue: () => VueAbonnement },
    { id: 'aide',     titre: 'Aide',      roles: ['patron', 'vendeur'], parent: 'plus', vue: () => VueAide },
  ],

  // Bouton « Retour » placé en haut des écrans rangés dans Plus
  htmlRetour() { return '<button class="btn gris petit-btn" data-retour style="margin-bottom:12px">&lsaquo; Retour</button>'; },

  // En-tête d'un écran du menu Plus : bouton Retour + titre
  entete(titre) { return this.htmlRetour() + '<h2>' + esc(titre) + '</h2>'; },
  // Le bouton Retour est géré par un écouteur unique (voir installerEvenements) : rien à brancher ici
  brancherRetour() {},

  estPatron() { return this.role === 'patron'; },
  taux() { return Number(this.reglages.taux) || 2800; },
  nomComplet: '',
  nomVendeur() { return this.nomComplet || (this.role === 'patron' ? 'Patron' : 'Vendeur'); },

  // Montant (en USD) affiché dans la devise principale choisie, l'autre devise en petit
  montantHtml(usd) {
    const t = this.taux();
    if (this.reglages.affichage === 'CDF') {
      return '<span class="gras">' + formatCDF(usd * t) + '</span> <small class="petit">' + formatUSD(usd) + '</small>';
    }
    return '<span class="gras">' + formatUSD(usd) + '</span> <small class="petit">' + formatCDF(usd * t) + '</small>';
  },
  montantTexte(usd) { return formatDeuxDevises(usd, this.taux()); },

  // ---------- Démarrage ----------
  async demarrer() {
    try {
      await DB.ouvrir();
      await this.chargerReglages();
    } catch (e) {
      $('#chargement').innerHTML = '<div class="carte"><b>Erreur au démarrage</b><p>' + esc(e.message) +
        '</p><p class="petit">Fermez le mode navigation privée ou libérez de l\'espace sur le téléphone.</p></div>';
      return;
    }
    this.installerEvenements();
    this.enregistrerServiceWorker();
    $('#chargement').hidden = true;
    $('#app').hidden = false;
    const recoveryToken = window.AuthUI?.recupererTokenDeRecuperation?.();
    if (recoveryToken) { try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {} AuthUI.afficherRecupTel('Les liens ne sont plus utilisés. Entrez votre numéro : nous vous envoyons un code à saisir ici.'); return; }
    Abonnement.lireRetourPaiement();
    await this.restaurerSession();
  },

  // Session longue : un simple rafraîchissement de la page (ou la fermeture/réouverture de l'application)
  // ne demande plus le mot de passe. Fonctionne aussi sans Internet grâce au profil gardé sur l'appareil.
  async restaurerSession() {
    const session = Auth.getSession();
    if (!session || !session.user) { this.afficherConnexion(); return; }
    try {
      await Chargeur.pendant(async () => {
        if (navigator.onLine) { try { await Auth.ensureFreshSession(); } catch (e) { if (!e.reseau) throw e; } }
        await this.apresAuthentification(Auth.getSession() || session);
      }, 'Ouverture de votre boutique…');
    } catch (e) {
      console.warn('Session non restaurée :', e);
      try { Diag.noter('restauration', e); } catch (_) {}
      this.afficherConnexion();
      AuthUI.montrerErreur(e);
    }
  },

  async chargerReglages() {
    const r = this.reglages;
    for (const cle of Object.keys(r)) r[cle] = await DB.lireParam(cle, r[cle]);
    // Les anciens PIN locaux ne servent plus à authentifier un compte SaaS.
    // Ils pourront éventuellement être conservés plus tard comme verrouillage local
    // après authentification, mais jamais comme preuve d'identité côté serveur.
    $('#nomBoutique').textContent = r.nomBoutique || 'EvoBuskin';
  },

  // ===== Suspension : contrôle de l'accès =====
  async verifierAcces(userId) {
    const cle = 'evo_acces_bloque_' + userId;
    let statut = null;
    if (navigator.onLine) {
      try { const r = await CloudDB.rpc('app_access_status', {}); statut = r && r.status; } catch (_) { statut = null; }
      try { if (statut === 'ok') localStorage.removeItem(cle); else if (statut) localStorage.setItem(cle, statut); } catch (_) {}
    } else {
      try { statut = localStorage.getItem(cle) || 'ok'; } catch (_) { statut = 'ok'; }
    }
    if (statut && statut !== 'ok') { this.afficherBlocage(statut); return true; }
    return false;
  },
  surveillerAcces(userId) {
    if (this._accesSurveille) return; this._accesSurveille = true;
    const test = async () => { if (!this.role || !navigator.onLine || document.hidden) return; await this.verifierAcces(userId); };
    document.addEventListener('visibilitychange', test);
    window.addEventListener('online', test);
    setInterval(test, 5 * 60 * 1000);
  },
  afficherBlocage(statut) {
    this.role = null; this.businessId = null;
    const texte = statut === 'business_suspended' ? 'La boutique est suspendue.' : 'Votre compte est suspendu.';
    let e = document.getElementById('ecranBloque');
    if (!e) { e = document.createElement('div'); e.id = 'ecranBloque'; document.body.appendChild(e); }
    e.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:system-ui,sans-serif';
    e.innerHTML = '<div style="max-width:340px"><div style="font-size:3rem">🔒</div><h2 style="margin:8px 0">Accès suspendu</h2><p style="color:#444;line-height:1.5">' + texte + '<br>Contactez le support :<br><b>support@evobuskin.com</b><br><b>+243 895006995</b></p><button id="bloqueOk" style="margin-top:14px;padding:12px 22px;border:0;border-radius:10px;background:#1f6feb;color:#fff;font-size:1rem">Se déconnecter</button></div>';
    document.getElementById('bloqueOk').onclick = async () => { try { await Auth.signOut(); } catch (_) {} location.reload(); };
    try { Auth.signOut(); } catch (_) {}
  },

  async sauverReglage(cle, valeur) {
    this.reglages[cle] = valeur;
    await DB.ecrireParam(cle, valeur);
    if (cle === 'nomBoutique') $('#nomBoutique').textContent = valeur || 'EvoBuskin';
    // Les réglages partagés suivent le compte, pas le navigateur. Les changements
    // restent en file locale hors connexion puis sont envoyés par SyncManager.
    if (this.role === 'patron' && this.businessId && ['nomBoutique', 'telBoutique', 'affichage'].includes(cle)) {
      try { await SyncManager.mettreEnFile('settings_update', { p_settings: { [cle]: valeur } }); }
      catch (e) { console.warn('Réglage local conservé; synchronisation serveur en attente.', e); }
    }
  },

  enregistrerServiceWorker() {
    // Fonctionne en https ou sur localhost. Sans effet (et sans erreur) ailleurs.
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* pas grave : l'app marche quand même en ligne */ });
    }
  },

  installerEvenements() {
    const majReseau = () => {
      const el = $('#etatReseau');
      el.textContent = navigator.onLine ? 'En ligne' : 'Hors ligne';
      el.classList.toggle('hors-ligne', !navigator.onLine);
    };
    window.addEventListener('online', majReseau);
    window.addEventListener('offline', majReseau);
    majReseau();

    // Le bouton rond de l'en-tête ouvre « Mon profil » (photo, nom, Se déconnecter)
    $('#btnQuitter').addEventListener('click', () => Profil.ouvrir());
    // Bouton « Retour » des écrans du menu Plus (un seul écouteur pour tous les écrans)
    $('#vue').addEventListener('click', (e) => { if (e.target.closest('[data-retour]')) this.aller('plus'); });
    $('#vue').addEventListener('click', async (e) => {
      if (e.target.closest('#btnAbandonSync')) { this.abandonnerBloquees(); return; }
      const bouton = e.target.closest('#btnRetrySync');
      if (!bouton) return;
      bouton.disabled = true;
      try {
        await SyncManager.retryBlocked();
        await SyncManager.syncNow();
        const cloud = await CloudSnapshotSync.tirer({ force: true });
        const enAttente = await DB.syncQueueListe({ businessId: this.businessId });
        if (!enAttente.length && cloud.ok) toast('Toutes les opérations sont synchronisées.', 'ok');
        else toast(enAttente.length + ' opération(s) restent à synchroniser. Consultez le message d’erreur et vérifiez la connexion.', 'erreur');
      } catch (err) { toast(Reseau.estErreurReseau(err) ? Reseau.MESSAGE : 'Synchronisation impossible : ' + (err.message || err), 'erreur'); }
      finally { if (bouton.isConnected) bouton.disabled = false; await this.rafraichir(); }
    });
    ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { this.derniereActivite = Date.now(); }, { passive: true }));
    // Retour d'Internet : on propose de se reconnecter si l'ouverture s'est faite sans Internet
    window.addEventListener('online', () => {
      AuthHorsLigne.envoyerEchecsEnAttente();
      if (this.role && this.sansJeton && !Auth.getSession()) toast('Connexion rétablie. Reconnectez-vous pour envoyer vos ventes.', 'ok');
    });
    $('#vue').addEventListener('click', (e) => {
      if (e.target.closest('#btnReconnecter')) this.reconnecter();
      if (e.target.closest('[data-aller-compte]')) this.aller(this.estPatron() ? 'reglages' : 'compte');
      if (e.target.closest('[data-aller-abonnement]')) this.aller('abonnement');
    });
    // Bouton « Débloquer » placé dans une fenêtre : on ferme la fenêtre puis on ouvre « Mon abonnement »
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-aller-abonnement]');
      if (!b || !b.closest('.fond-fenetre')) return;
      $$('.fond-fenetre').forEach((x) => x.remove());
      document.body.classList.remove('modal-ouvert');
      this.aller('abonnement');
    });
    $('#nomBoutique').addEventListener('click', () => { if (this.estPatron() && this.role) this.aller('boutiques'); });
    // Bouton « ? » de la barre du haut : ouvre l'Aide depuis n'importe quel écran
    // « ? » : visite guidée de l'écran ouvert (ou l'Aide complète s'il n'a pas de visite)
    $('#btnAide').addEventListener('click', () => { if (!this.role) return; if (window.Visites && this.onglet !== 'aide' && Visites.existe(this.onglet)) Visites.lancer(this.onglet, { force: true }); else this.ouvrirAide(); });
    $('#vue').addEventListener('click', (e) => { if (e.target.closest('[data-recharger-ecran]')) this.rafraichir(); });

    // Bouton "Installer l'application" proposé par Chrome
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); this.invitationInstall = e; });
  },

  // ---------- Authentification SaaS ----------
  verrouiller() {
    this.role = null;
    this.businessId = null;
    this.sansJeton = false;
    this.suppressionPrevue = null;
    TempsReel.arreter();
    Abonnement.arreter(); if (window.Annonces) Annonces.arreter();
    SyncManager.stop();
    CloudSnapshotSync.arreter();
    SyncManager.configure(null);
    $$('.fond-fenetre').forEach((f) => f.remove());
    document.body.classList.remove('modal-ouvert');
    Auth.signOut().finally(() => this.afficherConnexion());
  },

  // Déconnexion volontaire : on note l'événement dans le journal AVANT de fermer la session
  async deconnecter() {
    if (window.Profil) Profil.reinitialiser();
    try {
      if (this.businessId && navigator.onLine && Auth.getSession()) {
        await Promise.race([
          CloudDB.rpc('v19_log_event', { p_business_id: this.businessId, p_action: 'deconnexion', p_payload: { par: this.nomVendeur() }, p_op_id: SyncManager.uuid() }),
          new Promise((ok) => setTimeout(ok, 2500))
        ]);
      }
      await Audit.log('deconnexion', {});
    } catch (_) { /* la déconnexion ne doit jamais être bloquée */ }
    this.verrouiller();
  },

  afficherConnexion() {
    this.role = null;
    const montrer = () => { if (window.AuthUI) (AuthUI.demarrer || AuthUI.afficherConnexion)(); };
    let auto = true;
    try { auto = !navigator.webdriver && !localStorage.getItem('evo_visites_off'); } catch (_) {}
    if (auto && window.Onboarding && !Onboarding.dejaVu()) Onboarding.afficher(montrer); else montrer();
  },

  async apresAuthentification(data) {
    const session = data || Auth.getSession();
    const user = session?.user;
    if (!user) throw new Error('Session d’authentification introuvable.');

    this.nomComplet = String(user.user_metadata?.full_name || '').trim();
    this.utilisateurLocal = user;
    // Le rôle doit venir de la base sécurisée, jamais d'un champ contrôlé par le client.
    // Le profil sera créé/attribué par le backend Supabase dans l'étape suivante.
    let profile = null;
    try {
      profile = await Auth.getProfile(user.id, session.access_token);
      if (profile) AuthHorsLigne.memoriserProfil(user.id, profile);
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        Auth.clearSession();
        throw new Error('Votre session a expiré. Reconnectez-vous.');
      }
      // Pas d'Internet ou serveur momentanément indisponible : profil gardé sur l'appareil
      profile = AuthHorsLigne.profil(user.id);
      if (!profile) throw (Reseau.estErreurReseau(e) || !navigator.onLine ? Reseau.erreur() : new Error('Impossible de charger votre profil. Réessayez dans un instant.'));
    }
    if (!profile || !profile.role || !['patron', 'vendeur'].includes(profile.role)) {
      throw new Error('Votre compte est créé, mais votre rôle n’est pas encore configuré. Contactez l’administrateur.');
    }
    this.role = profile.role;
    this.businessId = profile.business_id;
    if (!this.businessId) throw new Error('Boutique sécurisée introuvable.');
    if (profile.role === 'patron') {
      // règle de double authentification : réglage local OU règle de la plateforme (interface d'administration)
      let exigee = !!(window.AUTH_CONFIG && window.AUTH_CONFIG.requireMfa === true);
      if (!exigee && navigator.onLine) { try { const pol = await CloudDB.rpc('app_security_policy', {}); exigee = !!(pol && pol.require_mfa_owner); } catch (_) { /* fonction absente ou réseau : pas d'exigence supplémentaire */ } }
      const mfa = exigee ? await Auth.requirePatronMfa() : { enrolled: true, aal2: true };
      if (!mfa.enrolled || !mfa.aal2) {
        AuthUI.afficherMfaSetup(mfa, () => this.apresAuthentification(Auth.getSession()));
        return;
      }
    }
    // Compte ou boutique suspendus par l'administration : plus aucun accès (en ligne comme hors ligne)
    if (await this.verifierAcces(user.id)) return;
    this.surveillerAcces(user.id);
    SyncManager.configure(this.businessId);
    this.reglages.nomBoutique = profile.business_name || this.reglages.nomBoutique;
    $('#nomBoutique').textContent = this.reglages.nomBoutique || 'EvoBuskin';
    // OUVERTURE RAPIDE : si cet appareil possède déjà les données de cette boutique, on ouvre les écrans tout de suite
    // avec ces données, et la mise à jour depuis le serveur se fait en arrière-plan (l'écran se redessine seul).
    // Première ouverture sur un appareil : on télécharge d'abord (le chargeur reste affiché).
    const lie = await DB.lireParam('cloudBusinessId', null);
    if (lie && String(lie) !== String(this.businessId)) {
      const message = 'Cet appareil contient déjà les données d’une autre boutique. Pour éviter de mélanger deux commerces, utilisez un autre téléphone ou un profil de navigateur séparé.';
      this.role = null; this.businessId = null;
      await Auth.signOut();
      throw new Error(message);
    }
    const dejaLocal = !!lie && Number(await DB.lireParam('cloudSnapshotSyncedAt', 0)) > 0;
    if (dejaLocal) {
      const idBoutique = this.businessId;
      (async () => {
        try { await SyncManager.syncNow(); } catch (_) { /* la file sera réessayée plus tard */ }
        if (this.businessId !== idBoutique) return;
        const r = await CloudSnapshotSync.demarrer(idBoutique);
        if (this.businessId === idBoutique && r && r.ok && r.modifie && window.TempsReel) TempsReel.rafraichirVue();
      })();
      SyncManager.start();
    } else {
      // Réessayer d'abord les opérations locales en attente, puis télécharger l'état serveur.
      await SyncManager.syncNow();
      SyncManager.start();
      const cloudPull = await CloudSnapshotSync.demarrer(this.businessId);
      if (!cloudPull?.ok && cloudPull?.raison !== 'hors-ligne') {
        toast('Vos données n’ont pas pu être téléchargées. Vérifiez votre connexion puis rouvrez l’application.', 'erreur');
      }
    }
    TempsReel.demarrer(this.businessId);
    Abonnement.demarrer(); if (window.Annonces) Annonces.demarrer(this.businessId);
    this.ouvrirSession(profile.role);
    if (profile.role === 'patron' && Abonnement.paiementEnAttente()) this.aller('abonnement');
    this.verifierSuppression();
  },

  // Changer de boutique (patron avec plusieurs boutiques). Les données de chaque boutique restent en ligne ;
  // l'appareil ne garde que celles de la boutique ouverte, après avoir tout envoyé.
  async changerBoutique(id) {
    if (!navigator.onLine || !Auth.getSession()) throw Reseau.erreur();
    if (String(id) === String(this.businessId)) return;
    await SyncManager.syncNow();
    const enAttente = (await DB.syncQueueListe({ businessId: this.businessId })).filter((x) => x.status !== 'synced');
    if (enAttente.length) throw new Error('PENDING_OPERATIONS');
    await CloudDB.rpc('v19_set_active_business', { p_business_id: id });
    SyncManager.stop(); CloudSnapshotSync.arreter(); TempsReel.arreter(); Abonnement.arreter(); if (window.Annonces) Annonces.arreter(); SyncManager.configure(null);
    await DB.toutEffacer(['audit', 'sync_queue']);
    Object.assign(this.reglages, { taux: 2800, nomBoutique: 'Ma Boutique', telBoutique: '', affichage: 'USD', derniereSauvegarde: 0 });
    this.suppressionPrevue = null;
    await this.apresAuthentification(Auth.getSession());
  },

  // Abandonne les opérations bloquées (elles ne seront jamais envoyées) — après confirmation
  async abandonnerBloquees() {
    const uid = DB.uidCourant();
    const bloquees = (await DB.syncQueueListe({ businessId: this.businessId, userId: uid })).filter((x) => x.status === 'blocked' || x.status === 'failed');
    if (!bloquees.length) return;
    if (!(await confirmer('Abandonner les opérations bloquées', bloquees.length + ' opération(s) ne seront jamais envoyées au serveur (par exemple une vente de test). Cette action est définitive.', 'Abandonner', true))) return;
    for (const r of bloquees) await DB.marquerSync(r.id, { status: 'synced', lastError: 'Abandonnée par l\'utilisateur' });
    toast(bloquees.length + ' opération(s) abandonnée(s)', 'ok');
    this.rafraichir();
  },

  // Suppression de compte demandée ? (affiche un rappel avec le bouton Annuler)
  async verifierSuppression() {
    try {
      if (!navigator.onLine || !Auth.getSession()) return;
      const quand = await CloudDB.rpc('v19_account_deletion_status', {});
      this.suppressionPrevue = quand || null;
    } catch (_) { /* sans importance */ }
  },

  // Connexion sans Internet : le profil vient de l'appareil (voir auth-hors-ligne.js)
  async ouvrirSessionHorsLigne(user, profile) {
    this.role = profile.role;
    this.businessId = profile.business_id;
    this.sansJeton = !Auth.getSession();
    this.utilisateurLocal = user;
    this.nomComplet = String(user.user_metadata?.full_name || '').trim();
    SyncManager.configure(this.businessId);
    this.reglages.nomBoutique = profile.business_name || this.reglages.nomBoutique;
    $('#nomBoutique').textContent = this.reglages.nomBoutique || 'EvoBuskin';
    Abonnement.demarrer(); if (window.Annonces) Annonces.demarrer(this.businessId);
    this.ouvrirSession(profile.role);
    toast('Mode hors ligne : vos ventes seront envoyées dès le retour d’Internet.');
  },

  // Après une ouverture hors ligne : se reconnecter avec Internet pour envoyer les opérations en attente
  reconnecter() {
    const email = Auth.identifiant(this.utilisateurLocal);
    const tel = Auth.estTel(email);
    const f = ouvrirFenetre('Reconnexion au serveur',
      '<p class="petit">Entrez votre ' + (tel ? 'mot de passe' : 'mot de passe') + ' pour envoyer vos ventes et mettre à jour vos données.</p>' +
      '<label class="champ"><span>' + (tel ? 'Mot de passe' : 'Mot de passe') + '</span><input id="rcMdp" type="password" autocomplete="current-password"' + (tel ? ' maxlength="5" autocapitalize="off"' : '') + '></label>' +
      '<div class="bandeau rouge" id="rcErr" hidden></div><button class="btn" id="rcOk">Se reconnecter</button>');
    $('#rcOk', f.el).addEventListener('click', async () => {
      const mdp = $('#rcMdp', f.el).value;
      if (!mdp) return;
      try {
        const data = await Auth.signIn(email, mdp);
        f.fermer();
        this.sansJeton = false; await this.apresAuthentification(data);
      } catch (e) { const er = $('#rcErr', f.el); er.textContent = /invalid login/i.test(e.message || '') ? (tel ? 'Mot de passe incorrect.' : 'Mot de passe incorrect.') : (e.evo ? e.message : Reseau.traduire(e)); er.hidden = false; }
    });
  },

  ouvrirSession(role) {
    this.role = role;
    this.derniereActivite = Date.now();
    $('#infoRole').textContent = role === 'patron' ? 'Patron' : 'Vendeur';
    $('#menu').hidden = false;
    $('#btnQuitter').hidden = false;
    $('#btnAide').hidden = false;
    const visibles = this.onglets.filter((o) => o.roles.includes(role) && !o.parent);
    $('#menu').innerHTML = visibles.map((o) =>
      '<button data-onglet="' + o.id + '"><span class="ico">' + o.icone + '</span>' + o.titre + '</button>').join('');
    $$('#menu button').forEach((b) => b.addEventListener('click', () => this.aller(b.dataset.onglet)));
    this.aller('caisse');
    if (window.Profil) Profil.charger();
  },

  async aller(id) {
    const onglet = this.onglets.find((o) => o.id === id);
    if (!onglet || !onglet.roles.includes(this.role)) return; // sécurité : pas d'accès sans le bon rôle
    this.onglet = id;
    $$('#menu button').forEach((b) => b.classList.toggle('actif', b.dataset.onglet === (onglet.parent || id)));
    const vue = $('#vue');
    vue.scrollTop = 0;
    // Boutique verrouillée par le niveau d'abonnement (au-delà du nombre de boutiques autorisé) : rien d'utilisable sauf l'aide,
    // l'abonnement et le changement de boutique. Les données sont conservées.
    if (Abonnement.boutiqueVerrouillee() && !['aide', 'abonnement', 'boutiques', 'plus', 'compte', 'reglages'].includes(id)) { Abonnement.boutiqueBloquee(vue); return; }
    // Fonctions réservées à certains niveaux d'abonnement (le serveur applique aussi la règle)
    const exigence = { achats: 'purchases', depenses: 'expenses', import: 'import' }[id];
    if (exigence && !Abonnement.peut(exigence)) { Abonnement.pageBloquee(vue, exigence, onglet.titre); return; }
    // « Chargement… » n'apparaît que si l'écran met plus de 150 ms à s'afficher (les écrans locaux sont instantanés)
    const jeton = ++this.numeroAffichage;
    const attente = setTimeout(() => { if (jeton === this.numeroAffichage && !vue.dataset.pret) vue.innerHTML = '<div class="chargement-ecran"><span class="rond"></span><span>Chargement…</span></div>'; }, 150);
    delete vue.dataset.pret;
    try {
      await onglet.vue().afficher(vue);
      vue.dataset.pret = '1';
      if (window.Visites) Visites.auto(id);
    } catch (e) {
      console.error(e);
      vue.innerHTML = '<div class="carte danger"><b>Une erreur est survenue</b><p class="petit">' + esc(Reseau.traduire(e)) + '</p>' +
        '<button class="btn contour" data-recharger-ecran style="margin-top:8px">Réessayer</button></div>';
    } finally { clearTimeout(attente); }
  },

  // Ouvre l'Aide en mémorisant l'écran d'où l'on vient (le bouton Retour de l'Aide y ramène)
  ouvrirAide(sujet) {
    if (this.onglet && this.onglet !== 'aide') this.ongletAvantAide = this.onglet;
    if (sujet && window.VueAide) VueAide.sujetDemande = sujet;
    return this.aller('aide');
  },

  // Recharge l'écran en cours (après une modification)
  rafraichir() { return this.aller(this.onglet); },

  // ---------- Messages d'avertissement pour le patron ----------
  async bandeaux() {
    let html = Abonnement.bandeau();
    if (this.suppressionPrevue) {
      html += '<div class="bandeau rouge"><b>Suppression de votre compte prévue le ' + esc(formatDate(new Date(this.suppressionPrevue).getTime())) + '.</b> Vos données seront alors effacées définitivement.' +
        '<button class="btn contour" data-aller-compte style="margin-top:8px">Voir / annuler</button></div>';
    }
    if (this.sansJeton && navigator.onLine && !Auth.getSession()) {
      html += '<div class="bandeau"><b>Mode hors ligne</b> : vos opérations ne sont pas encore envoyées.' +
        '<button class="btn contour" id="btnReconnecter" style="margin-top:8px">Se reconnecter pour envoyer</button></div>';
    }
    if (this.businessId) {
      const uid = DB.uidCourant();
      const toutes = await DB.syncQueueListe({ businessId: this.businessId });
      const file = toutes.filter((x) => !x.userId || x.userId === uid);
      const autresComptes = toutes.length - file.length;
      const bloquees = file.filter((x) => x.status === 'blocked' || x.status === 'failed');
      const enAttente = file.filter((x) => x.status === 'pending' || x.status === 'sending');
      if (file.length) {
        const dernierMessage = file.slice().reverse().find((x) => x.lastError)?.lastError;
        html += '<div class="bandeau ' + (bloquees.length ? 'rouge' : '') + '"><b>Envoi des données</b> : ' +
          enAttente.length + ' en attente, ' + bloquees.length + ' en échec/bloquée.' +
          (dernierMessage ? '<div class="petit">Dernière erreur : ' + esc(Reseau.lisible(dernierMessage)) + '</div>' : '') +
          '<button class="btn contour" id="btnRetrySync" style="margin-top:8px">Réessayer la synchronisation</button>' +
          (bloquees.length ? '<button class="btn gris" id="btnAbandonSync" style="margin:8px 0 0 8px">Abandonner les opérations bloquées</button>' : '') + '</div>';
      }
      if (autresComptes > 0) html += '<div class="bandeau">' + autresComptes + ' opération(s) enregistrée(s) avec un autre compte sur ce téléphone seront envoyées dès que ce compte se reconnecte.</div>';
    }
    if (!this.estPatron()) return html;
    const produits = (await DB.tout('produits')).filter((p) => p.actif !== false);
    const sansPrix = produits.filter(prixAFixer).length;
    if (sansPrix > 0) {
      html += '<div class="bandeau">' + sansPrix + ' produit(s) attendent leur prix de vente. Allez dans <b>Stock</b> puis « Prix à fixer ».</div>';
    }
    const ageJours = (Date.now() - (this.reglages.derniereSauvegarde || 0)) / 86400000;
    if (produits.length > 0 && ageJours > 7) {
      html += '<div class="bandeau">' + (this.reglages.derniereSauvegarde
        ? 'Dernière sauvegarde locale il y a ' + Math.floor(ageJours) + ' jours.'
        : 'Aucune sauvegarde locale faite pour l’instant.') + ' Les opérations synchronisées sont conservées sur le serveur; gardez aussi une copie de sauvegarde indépendante dans <b>Réglages</b>.</div>';
    }
    return html;
  }
};

window.addEventListener('DOMContentLoaded', () => App.demarrer());
