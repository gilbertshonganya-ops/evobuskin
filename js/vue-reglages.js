/* EvoBuskin - écran RÉGLAGES (patron) : boutique, taux, sauvegarde, démo */
const VueReglages = {
  async afficher(conteneur) {
    const r = App.reglages;
    // Compte « numéro » : le téléphone de la boutique EST le numéro du compte (modifiable seulement avec l'e-mail confirmé)
    const identCompte = Auth.identifiant((Auth.getSession() || {}).user || App.utilisateurLocal);
    const parNumero = Auth.estTel(identCompte);
    const numCompte = parNumero ? identCompte.split('@')[0] : '';
    const local = (n) => '0' + n.slice(3, 5) + ' ' + n.slice(5, 8) + ' ' + n.slice(8);
    if (parNumero && r.telBoutique !== '0' + numCompte.slice(3)) { try { await App.sauverReglage('telBoutique', '0' + numCompte.slice(3)); } catch (_) {} }
    conteneur.innerHTML =
      '<div class="carte"><h3>Ma boutique</h3><div style="height:8px"></div>' +
        '<label class="champ"><span>Nom de la boutique (sur les reçus)</span><input id="rNom" autocomplete="off" value="' + esc(r.nomBoutique) + '"></label>' +
        (parNumero
          ? '<label class="champ"><span>Téléphone de la boutique</span><input id="rTel" value="' + esc(local(numCompte)) + '" readonly></label>' +
            '<p class="petit">C’est le numéro de votre compte. Pour le changer, il faut retaper votre adresse e-mail confirmée.</p>' +
            '<button class="btn contour" id="rChangeTel" type="button">Changer mon numéro</button><div style="height:10px"></div>'
          : '<label class="champ"><span>Téléphone de la boutique</span><input id="rTel" inputmode="tel" maxlength="17" autocomplete="off" placeholder="0895006995" value="' + esc(r.telBoutique) + '"></label>') +
        '<button class="btn" id="rSaveBoutique">Enregistrer</button></div>' +

      '<div class="carte"><h3>Taux de change</h3><div style="height:8px"></div>' +
        '<label class="champ"><span>1 dollar ($) = combien de francs (FC) ?</span><input id="rTaux" inputmode="decimal" autocomplete="off" value="' + esc(r.taux) + '"></label>' +
        '<label class="champ"><span>Devise affichée en grand</span><select id="rAff"><option value="USD">Dollars ($)</option><option value="CDF">Francs (FC)</option></select></label>' +
        '<p class="petit">Les anciennes ventes gardent le taux du jour où elles ont été faites. Pensez à mettre à jour le taux chaque matin.</p>' +
        '<button class="btn" id="rSaveTaux">Enregistrer</button></div>' +

      '<div class="carte"><h3>Sauvegarde</h3><div style="height:8px"></div>' +
        '<p class="petit">' + (r.derniereSauvegarde ? 'Dernière sauvegarde : ' + formatDateHeure(r.derniereSauvegarde) : 'Aucune sauvegarde faite.') + '</p>' +
        '<div class="pile">' +
          '<button class="btn" id="rExport">Sauvegarder</button>' +
          '<button class="btn contour" id="rImport">Restaurer une sauvegarde</button>' +
          '<input type="file" id="fichierImport" accept="application/json,.json" hidden>' +
          '<button class="btn gris" id="rCsvVentes">Exporter les ventes (Excel/CSV)</button>' +
          '<button class="btn gris" id="rCsvStock">Exporter le stock (Excel/CSV)</button>' +
        '</div></div>' +
      '<div id="zoneCompte"></div>' +
      '<div class="carte"><h3>Aide</h3><p class="petit">Besoin de comprendre une fonction ? L’Aide explique tout, pas à pas.</p><button class="btn" id="rAide">Ouvrir l’aide</button><p class="petit" style="margin-top:12px">Un problème qui revient ? Copiez le rapport et envoyez-le au support : il aide à trouver la cause rapidement. Il ne contient ni mot de passe ni adresse email.</p><button class="btn gris" id="rRapport">Copier le rapport pour le support</button></div>' +
      '<p class="petit texte-centre" style="margin:14px 0">EvoBuskin &middot; vos données sur tous vos appareils<br><a href="conditions.html" target="_blank" rel="noopener">Conditions d’utilisation</a> &middot; <a href="confidentialite.html" target="_blank" rel="noopener">Politique de confidentialité</a></p>';

    $('#rAff').value = r.affichage;
    $('#rAide').addEventListener('click', () => App.ouvrirAide());
    $('#rRapport').addEventListener('click', async () => { const ok = await Diag.copier(); toast(ok ? 'Rapport copié : envoyez-le au support.' : 'Copie impossible.', ok ? 'ok' : 'erreur'); });
    VueCompte.afficher($('#zoneCompte'), true); // mot de passe et suppression de compte

    if (parNumero) $('#rChangeTel').addEventListener('click', () => {
      const session = Auth.getSession(); const emailReel = String(session?.user?.email || '');
      if (!emailReel || Auth.estTel(emailReel)) {
        toast('Ajoutez d’abord une adresse e-mail de récupération (carte « E-mail de récupération » plus bas).', 'erreur'); return;
      }
      if (!navigator.onLine) { toast(Reseau.MESSAGE, 'erreur'); return; }
      const f = ouvrirFenetre('Changer mon numéro',
        '<p class="petit">Pour votre sécurité, retapez votre adresse e-mail confirmée et votre mot de passe.</p>' +
        '<label class="champ"><span>Nouveau numéro</span><div class="champ-tel"><b>+243</b><input id="cnTel" type="tel" inputmode="numeric" maxlength="12" placeholder="812 345 678"></div></label>' +
        '<label class="champ"><span>Votre adresse e-mail confirmée</span><input id="cnEmail" type="email" autocomplete="email" maxlength="254"></label>' +
        '<label class="champ"><span>Mot de passe actuel</span><input id="cnPin" type="password" maxlength="5" autocapitalize="characters" autocomplete="current-password"></label>' +
        '<div class="bandeau rouge" id="cnErr" hidden></div><button class="btn" id="cnOk">Changer mon numéro</button>');
      const err = (m) => { const e = $('#cnErr', f.el); e.textContent = m; e.hidden = !m; };
      $('#cnPin', f.el).addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 5); });
      $('#cnTel', f.el).addEventListener('input', (e) => { let n = e.target.value.replace(/\D/g, ''); if (n.startsWith('243') && n.length > 9) n = n.slice(3); n = n.replace(/^0+/, '').slice(0, 9); e.target.value = [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9)].filter(Boolean).join(' '); });
      $('#cnOk', f.el).addEventListener('click', async () => {
        err(''); const ok = $('#cnOk', f.el); ok.disabled = true;
        try {
          const nouveau = Auth.normaliserNumero($('#cnTel', f.el).value);
          const pin = $('#cnPin', f.el).value;
          await Auth.changerNumero($('#cnEmail', f.el).value.trim(), nouveau, pin);
          try { await AuthHorsLigne.memoriser(Auth.emailTech(nouveau), pin, (Auth.getSession() || {}).user || App.utilisateurLocal); } catch (_) {}
          if (App.utilisateurLocal) App.utilisateurLocal = { ...App.utilisateurLocal, user_metadata: { ...(App.utilisateurLocal.user_metadata || {}), telephone: nouveau } };
          await App.sauverReglage('telBoutique', '0' + nouveau.slice(3));
          Audit.log('reglages_modifies', { 'numéro du compte': ['***', 'modifié'] });
          f.fermer(); toast('Numéro modifié', 'ok'); this.afficher(conteneur);
        } catch (e) { err(/invalid login/i.test(e.message || '') ? 'Mot de passe incorrect.' : e.evo ? e.message : Reseau.traduire(e)); }
        finally { ok.disabled = false; }
      });
    });

    $('#rSaveBoutique').addEventListener('click', async () => {
      const nom = $('#rNom').value.trim();
      if (!nom) { toast('Le nom de la boutique est obligatoire', 'erreur'); return; }
      const vt = parNumero ? { ok: true, local: '0' + numCompte.slice(3) } : validerTelRDC($('#rTel').value);
      if (!vt.ok) { toast(MESSAGE_TEL_RDC, 'erreur'); return; }
      const avant = { nom: App.reglages.nomBoutique || '', tel: App.reglages.telBoutique || '' };
      await App.sauverReglage('nomBoutique', nom);
      await App.sauverReglage('telBoutique', vt.local);
      const d = {};
      if (avant.nom !== nom) d['nom de la boutique'] = [avant.nom || '-', nom];
      if (avant.tel !== vt.local) d['téléphone de la boutique'] = [avant.tel || '-', vt.local || '-'];
      if (Object.keys(d).length) Audit.log('reglages_modifies', d);
      toast('Boutique enregistrée', 'ok');
    });

    $('#rSaveTaux').addEventListener('click', async () => {
      const t = lireNombre($('#rTaux').value);
      if (isNaN(t) || t < 1 || t > 100000) { toast('Taux invalide (exemple : 2800)', 'erreur'); return; }
      const ancienTaux = r.taux;
      await App.sauverReglage('taux', t);
      if (Number(ancienTaux) !== t) {
        try {
          await SyncManager.mettreEnFile('exchange_rate', { p_rate: t });
        } catch (_) {}
        Audit.log('taux_modifie', { taux: [ancienTaux, t] });
      }
      const affAvant = r.affichage, affApres = $('#rAff').value;
      await App.sauverReglage('affichage', affApres);
      if (affAvant !== affApres) Audit.log('reglages_modifies', { 'devise affichée': [affAvant === 'CDF' ? 'Francs (FC)' : 'Dollars ($)', affApres === 'CDF' ? 'Francs (FC)' : 'Dollars ($)'] });
      toast('Taux enregistré : 1 $ = ' + formatCDF(t), 'ok');
      VueCaisse.panier = []; // les prix du panier dépendent du taux : on repart propre
    });

    $('#rExport').addEventListener('click', async () => {
      const sauvegarde = await DB.exporterTout();
      await enregistrerFichier('evobuskin-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(sauvegarde), 'application/json');
      await App.sauverReglage('derniereSauvegarde', Date.now());
      Audit.log('sauvegarde', { chiffree: false });
      toast('Sauvegarde créée. Gardez le fichier en lieu sûr.', 'ok'); App.rafraichir();
    });
    $('#rImport').addEventListener('click', () => $('#fichierImport').click());
    $('#fichierImport').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; this.restaurer(f); }); // value vidée : on peut rechoisir le même fichier
    $('#rCsvVentes').addEventListener('click', () => this.exporterCsvVentes());
    $('#rCsvStock').addEventListener('click', () => this.exporterCsvStock());
  },

  // Demande un mot de passe dans une fenêtre. Retourne le texte saisi, ou null si annulé.
  demanderMotDePasse(titre, message, confirmation) {
    return new Promise((resolve) => {
      let valeur = null;
      const f = ouvrirFenetre(titre,
        '<p class="petit">' + esc(message) + '</p>' +
        '<label class="champ"><span>Mot de passe</span><input id="mdp1" type="password" autocomplete="off"></label>' +
        (confirmation ? '<label class="champ"><span>Répétez le mot de passe</span><input id="mdp2" type="password" autocomplete="off"></label>' : '') +
        '<button class="btn" id="mdpOk">Valider</button>', { auFermer: () => resolve(valeur), verrouille: true });
      $('#mdp1', f.el).focus();
      $('#mdpOk', f.el).addEventListener('click', () => {
        const a = $('#mdp1', f.el).value;
        if (a.length < 6) { toast('Le mot de passe doit avoir au moins 6 caractères', 'erreur'); return; }
        if (confirmation && a !== $('#mdp2', f.el).value) { toast('Les deux mots de passe sont différents', 'erreur'); return; }
        valeur = a; f.fermer();
      });
    });
  },

  async sauvegardeChiffree() {
    if (!Coffre.disponible()) { toast('Le chiffrement exige HTTPS (ou localhost). Hébergez l\'application en HTTPS.', 'erreur'); return; }
    const mdp = await this.demanderMotDePasse('Protéger la sauvegarde',
      'Choisissez un mot de passe (6 caractères minimum). ATTENTION : si vous le perdez, la sauvegarde sera impossible à ouvrir.', true);
    if (!mdp) return;
    try {
      toast('Chiffrement en cours...');
      const donnees = await DB.exporterTout();
      const fichier = await Coffre.chiffrer(JSON.stringify(donnees), mdp);
      await enregistrerFichier('evobuskin-sauvegarde-protegee-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(fichier), 'application/json');
      await App.sauverReglage('derniereSauvegarde', Date.now());
      Audit.log('sauvegarde', { chiffree: true });
      toast('Sauvegarde protégée créée', 'ok'); App.rafraichir();
    } catch (e) { toast(e.message, 'erreur'); }
  },

  async restaurer(fichier) {
    if (!fichier) return;
    try {
      let sauvegarde = JSON.parse(await fichier.text());
      if (sauvegarde && sauvegarde.chiffre) {
        const mdp = await this.demanderMotDePasse('Sauvegarde protégée', 'Entrez le mot de passe choisi lors de la sauvegarde.', false);
        if (!mdp) return;
        sauvegarde = JSON.parse(await Coffre.dechiffrer(sauvegarde, mdp));
      }
      if (!sauvegarde || !['EvoBuskin', 'AIVA Caisse'].includes(sauvegarde.application)) throw new Error('Ce fichier n\'est pas une sauvegarde EvoBuskin');
      const n = (sauvegarde.donnees.produits || []).length;
      if (!(await confirmer('Restaurer la sauvegarde', 'Cela REMPLACE toutes les données actuelles par celles du fichier (' + n + ' produits). Continuer ?', 'Restaurer', true))) return;
      // Le journal d'audit de ce téléphone est conservé s'il existe (sinon on prend celui de la sauvegarde)
      const auditActuel = await DB.tout('audit');
      if (auditActuel.length) sauvegarde.donnees.audit = auditActuel;
      await DB.importerTout(sauvegarde);
      await App.chargerReglages();
      VueCaisse.panier = [];
      await Audit.log('restauration', { produits: n, fichier: fichier.name });
      toast('Sauvegarde restaurée', 'ok');
      App.verrouiller(); // la session est fermée par précaution
    } catch (e) {
      toast(e instanceof SyntaxError ? 'Fichier illisible' : e.message, 'erreur');
    }
  },

  // CSV avec « ; » et BOM : s'ouvre correctement dans Excel en français
  csv(lignes) {
    const cellule = (x) => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"';
    return '\uFEFF' + lignes.map((l) => l.map(cellule).join(';')).join('\r\n');
  },
  async exporterCsvVentes() {
    if (!(await Abonnement.exiger('export_csv', 'Export CSV'))) return;
    const ventes = (await DB.tout('ventes')).sort((a, b) => a.date - b.date);
    const lignes = [['N°', 'Date', 'Heure', 'Articles', 'Total USD', 'Total FC', 'Bénéfice USD', 'Mode', 'Référence', 'Payé USD', 'Reste USD', 'Vendeur', 'Annulée']];
    ventes.forEach((v) => lignes.push([
      v.id, formatDate(v.date), formatHeure(v.date), v.lignes.map((l) => formatQuantite(l.qte) + ' x ' + l.nom).join(' | '),
      arrondi(v.totalUSD, 2), Math.round(v.totalUSD * v.taux), arrondi(v.totalUSD - (v.coutUSD || 0), 2),
      LIBELLES_MODE[v.mode] || v.mode, v.reference || '', arrondi(v.payeUSD, 2), arrondi(v.resteUSD || 0, 2), v.vendeur || '', v.annulee ? 'oui' : 'non'
    ]));
    await enregistrerFichier('evobuskin-ventes.csv', this.csv(lignes), 'text/csv');
  },
  async exporterCsvStock() {
    if (!(await Abonnement.exiger('export_csv', 'Export CSV'))) return;
    const produits = (await DB.tout('produits')).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const lignes = [['Produit', 'Catégorie', 'Code-barres', 'Devise', 'Prix achat', 'Prix vente', 'Stock', 'Seuil alerte']];
    produits.forEach((p) => lignes.push([p.nom, p.categorie, p.codeBarres, p.devise, p.prixAchat, p.prixVente, p.stock, p.seuil]));
    await enregistrerFichier('evobuskin-stock.csv', this.csv(lignes), 'text/csv');
  }
};
