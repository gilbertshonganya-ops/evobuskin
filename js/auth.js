/* EvoBuskin V9 - Auth robuste : refresh de session, email vérifié, MFA TOTP pour patron. */
const Auth = (() => {
  const STORAGE_KEY = 'evobuskin_auth_session_v2';
  const CONFIG = () => window.AUTH_CONFIG || {};
  let refreshTimer = null, refreshInFlight = null;
  function configure(){const c=CONFIG();return Boolean(c.supabaseUrl&&c.supabaseAnonKey)}
  function base(){return CONFIG().supabaseUrl.replace(/\/$/,'')}
  function headers(token){const c=CONFIG();const h={apikey:c.supabaseAnonKey,'Content-Type':'application/json'};if(token)h.Authorization='Bearer '+token;return h}
  async function request(path,options={}){if(!configure())throw new Error('Le service n\'est pas encore configuré. Contactez le support.');if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Reseau.erreur();let r;try{r=await fetch(base()+path,{...options,headers:{...headers(options.accessToken),...(options.headers||{})},cache:'no-store'})}catch(_){throw Reseau.erreur()}let d=null;try{d=await r.json()}catch(_){}if(!r.ok){const e=new Error(d?.msg||d?.message||d?.error_description||d?.error||('Erreur '+r.status+' '+path.split('?')[0]));e.code=d?.code||d?.error||r.status;e.status=r.status;try{Diag.noter('auth '+path.split('?')[0].replace('/auth/v1/',''),e)}catch(_){}throw e}return d}

  // ===== Connexion par numéro de téléphone (fonction serveur « evo-auth ») =====
  const DOMAINE_TEL = 'tel.evobuskin.app';
  const estTel = (id) => String(id || '').toLowerCase().endsWith('@' + DOMAINE_TEL);
  const emailTech = (numero) => numero + '@' + DOMAINE_TEL;
  const numeroDe = (id) => String(id || '').split('@')[0];
  // Numéros de la RDC : 9 chiffres après +243, le 1er groupe indique le réseau (Vodacom 81-83, Orange 80/84/85/89, Africell 90/91, Airtel 97-99)
  const RESEAUX = { '80': 'Orange', '81': 'Vodacom', '82': 'Vodacom', '83': 'Vodacom', '84': 'Orange', '85': 'Orange', '89': 'Orange', '90': 'Africell', '91': 'Africell', '97': 'Airtel', '98': 'Airtel', '99': 'Airtel' };
  function reseauDe(brut) { const n = String(brut || '').replace(/\D/g, '').replace(/^243/, '').replace(/^0+/, ''); return n.length >= 2 ? (RESEAUX[n.slice(0, 2)] || '') : ''; }
  function normaliserNumero(brut) {
    let n = String(brut || '').replace(/\D/g, '');
    if (n.length === 12 && n.startsWith('243')) n = n.slice(3); else if (n.length === 10 && n.startsWith('0')) n = n.slice(1);
    if (!/^\d{9}$/.test(n) || !RESEAUX[n.slice(0, 2)]) { const e = new Error('Numéro invalide. Tapez les 9 chiffres de votre numéro (il commence par 81, 82, 83, 84, 85, 89, 90, 91, 97, 98 ou 99).'); e.evo = true; e.code = 'PHONE_INVALID'; throw e; }
    return '243' + n;
  }
  function formaterNumero(n) { n = String(n || ''); return /^243\d{9}$/.test(n) ? '+243 ' + n.slice(3, 6) + ' ' + n.slice(6, 9) + ' ' + n.slice(9) : '+' + n; }
  // Identifiant utilisé pour la connexion : l'adresse « numéro » pour un compte téléphone, sinon l'e-mail
  function identifiant(user) { const t = user && user.user_metadata && user.user_metadata.telephone; return t ? emailTech(String(t)) : String((user && user.email) || ''); }
  function affichage(id) { return estTel(id) ? formaterNumero(numeroDe(id)) : String(id || ''); }
  const MESSAGES_EVO = {
    PHONE_CHANGE_EMAIL: 'Cette adresse e-mail n’est pas celle confirmée sur ce compte.', EMAIL_REQUIRED: 'Ajoutez et confirmez d’abord une adresse e-mail de récupération.',
    SUSPENDED: 'Ce compte est suspendu. Contactez le support : support@evobuskin.com ou +243 895006995.', REASON_REQUIRED: 'Indiquez un motif (5 caractères minimum).', PERMISSION_DENIED: 'Vous n’avez pas la permission pour cette action.',
    INVALID: 'Invalid login credentials', AAL2_REQUIRED: 'AAL2_REQUIRED',
    PHONE_INVALID: 'Numéro invalide. Tapez les 9 chiffres de votre numéro (ex. 812 345 678).', PHONE_EXISTS: 'Un compte existe déjà avec ce numéro. Appuyez sur « Me connecter ».',
    PIN_FORMAT: 'Le mot de passe doit avoir 5 caractères : 4 chiffres et 1 lettre majuscule (exemple : 4827K).',
    PIN_WEAK: 'Ce mot de passe est trop facile à deviner (1234, 1111…). Choisissez-en un autre.',
    NAME_REQUIRED: 'Indiquez votre nom.', SHOP_REQUIRED: 'Indiquez le nom de votre boutique.', INVITE_REQUIRED: 'Un code d’invitation est requis pour un vendeur.',
    INVITE_INVALID: 'Code d’invitation invalide, expiré ou déjà utilisé, ou limite d’utilisateurs atteinte. Demandez un nouveau code au propriétaire.',
    SIGNUP_FAILED: 'Impossible de créer le compte pour le moment. Réessayez plus tard.',
    CODE_INVALID: 'Code incorrect ou expiré.', EMAIL_INVALID: 'Cette adresse e-mail n’est pas valide.', EMAIL_USED: 'Cette adresse e-mail est déjà utilisée par un autre compte.',
    EMAIL_RATE: 'Trop d’e-mails envoyés. Patientez quelques minutes avant de réessayer.', EMAIL_FAILED: 'Impossible d’envoyer le code à cette adresse. Vérifiez-la ou réessayez plus tard.',
    AUTH_REQUIRED: 'Votre session a expiré. Reconnectez-vous.', NOT_TEL_ACCOUNT: 'Cette fonction concerne les comptes avec numéro de téléphone.',
    SERVER_CONFIG: 'Le service n’est pas encore prêt. Contactez le support.', SERVER_ERROR: 'Le service est momentanément indisponible. Réessayez dans un instant.', BAD_REQUEST: 'Demande invalide.'
  };
  async function evoAuth(action, corps, token) {
    if (!configure()) throw new Error('Le service n\'est pas encore configuré. Contactez le support.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Reseau.erreur();
    const c = CONFIG(); const h = { apikey: c.supabaseAnonKey, 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.supabaseAnonKey };
    if (token) h['x-evo-token'] = token;
    let r; try { r = await fetch(base() + '/functions/v1/evo-auth', { method: 'POST', headers: h, body: JSON.stringify({ action, ...corps }), cache: 'no-store' }); } catch (_) { throw Reseau.erreur(); }
    let d = null; try { d = await r.json(); } catch (_) {}
    if (!r.ok || !d || d.error) {
      const code = (d && d.error) || ('HTTP_' + r.status);
      let msg = MESSAGES_EVO[code] || 'Le service est momentanément indisponible. Réessayez dans un instant.';
      if (code === 'BLOQUE') { const m = Math.max(1, Math.ceil(Number(d.secondes || 60) / 60)); msg = 'Trop d’erreurs. Réessayez dans ' + (m > 1 ? m + ' minutes.' : '1 minute.'); }
      const e = new Error(msg); e.evo = true; e.code = code; e.status = r.status; if (code === 'BLOQUE') e.bloque = Number(d.secondes || 60);
      try { Diag.noter('evo-auth ' + action, e); } catch (_) {}
      throw e;
    }
    return d;
  }
  let dernierPin = null; // gardé en mémoire (jamais écrit sur le disque) pour confirmer un changement de code juste après la connexion
  async function signInTel(numero, pin) { const d = await evoAuth('login', { phone: numero, pin }); dernierPin = { pin, t: Date.now() }; saveSession(d.session); return d.session; }
  async function signUpTel({ phone, pin, fullName, accountType, businessName, inviteCode }) {
    const d = await evoAuth('signup', { phone, pin, full_name: fullName, type: accountType, business_name: businessName, invite_code: inviteCode || null });
    dernierPin = { pin, t: Date.now() }; saveSession(d.session); return d.session;
  }
  const jetonTel = (t) => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).user_metadata?.telephone || ''; } catch (_) { return ''; } };
  async function changerCodeTel(token, nouveau) {
    if (!dernierPin || Date.now() - dernierPin.t > 5 * 60 * 1000) throw new Error('Invalid login credentials');
    return evoAuth('change_pin', { old_pin: dernierPin.pin, new_pin: nouveau }, token).then((r) => { dernierPin = { pin: nouveau, t: Date.now() }; return r; });
  }
  const recupDebut = (numero) => evoAuth('recup_start', { phone: numero });
  async function recupFin(numero, code, nouveau) { const d = await evoAuth('recup_finish', { phone: numero, code, new_pin: nouveau }); dernierPin = { pin: nouveau, t: Date.now() }; saveSession(d.session); return d.session; }
  async function changerNumero(email, nouveau, pin) { const s = await ensureFreshSession(); const d = await evoAuth('phone_change', { email, new_phone: nouveau, pin }, s?.access_token); try { await refreshSession(); } catch (_) {} const s2 = getSession(); if (s2 && s2.user) { s2.user.user_metadata = { ...(s2.user.user_metadata || {}), telephone: nouveau }; saveSession(s2); } return d; }
  async function emailDebut(email) { const s = await ensureFreshSession(); return evoAuth('email_start', { email }, s?.access_token); }
  async function emailConfirmer(email, code) { const s = await ensureFreshSession(); const d = await evoAuth('email_confirm', { email, code }, s?.access_token); try { await refreshSession(); } catch (_) {} return d; }
  function saveSession(s){if(!s){clearSession();return}const x={...s};delete x.password;localStorage.setItem(STORAGE_KEY,JSON.stringify(x));scheduleRefresh(x)}
  function getSession(){try{return JSON.parse(localStorage.getItem(STORAGE_KEY)||'null')}catch(_){return null}}
  function clearSession(){if(refreshTimer)clearTimeout(refreshTimer);refreshTimer=null;localStorage.removeItem(STORAGE_KEY)}
  function scheduleRefresh(s=getSession()){if(refreshTimer)clearTimeout(refreshTimer);refreshTimer=null;if(!s?.refresh_token)return;const exp=Number(s.expires_at||0)*1000;const delay=Math.max(30000,exp?exp-Date.now()-60000:240000);refreshTimer=setTimeout(()=>refreshSession().catch(()=>{if(getSession()?.refresh_token)scheduleRefresh(getSession())}),Math.min(delay,20*60*1000))}
  // Renouvellement de la session. Plusieurs onglets ouverts renouvelaient le MÊME jeton en même temps :
  // le serveur considère alors le jeton comme « déjà utilisé » et ferme la session partout.
  // Désormais : un seul onglet renouvelle à la fois (verrou entre onglets), et les autres reprennent la session déjà renouvelée.
  async function refreshSession(){
    if(refreshInFlight)return refreshInFlight;
    const avant=getSession();
    if(!avant?.refresh_token)return null;
    const jetonAvant=avant.refresh_token;
    const travail=async()=>{
      const s=getSession();
      if(!s?.refresh_token)return null;
      if(s.refresh_token!==jetonAvant)return s;                 // un autre onglet vient de renouveler la session
      try{
        const d=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:s.refresh_token})});
        saveSession(d);return d;
      }catch(e){
        const maintenant=getSession();
        if(maintenant?.refresh_token&&maintenant.refresh_token!==jetonAvant)return maintenant; // renouvelée entre-temps ailleurs : on la garde
        if(!e.reseau&&(e.status===400||e.status===401||e.status===403))clearSession();
        throw e;
      }
    };
    refreshInFlight=(async()=>{
      try{return typeof navigator!=='undefined'&&navigator.locks&&navigator.locks.request?await navigator.locks.request('evobuskin-auth-refresh',travail):await travail()}
      finally{refreshInFlight=null}
    })();
    return refreshInFlight;
  }

  async function ensureFreshSession(){const s=getSession();if(!s)return null;if(typeof navigator!=='undefined'&&navigator.onLine===false)return s;const exp=Number(s.expires_at||0)*1000;if(exp&&exp-Date.now()<90000)return refreshSession();scheduleRefresh(s);return s}
  async function signUp({email,password,fullName,accountType,businessName,inviteCode}){if(accountType==='vendeur'&&!(inviteCode&&String(inviteCode).trim()))throw new Error('Un code d’invitation est requis pour un vendeur.');const d=await request('/auth/v1/signup',{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase(),password,data:{full_name:fullName.trim(),requested_account_type:accountType,business_name:businessName.trim(),invite_code:inviteCode?inviteCode.trim():null}})});if(d.access_token)saveSession(d);return d}
  async function signIn(email,password){if(estTel(email))return signInTel(numeroDe(email),password);const d=await request('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase(),password})});if(d.user&&d.user.email_confirmed_at===null)throw new Error('EMAIL_NOT_CONFIRMED');saveSession(d);return d}
  // Appel d'une fonction publique du serveur (sans être connecté)
  async function rpcPublic(fn,args){return request('/rest/v1/rpc/'+fn,{method:'POST',body:JSON.stringify(args||{})})}
  // Appel d'une fonction du serveur avec la session de l'utilisateur connecté
  async function rpcAvecJeton(fn,args,token){return request('/rest/v1/rpc/'+fn,{method:'POST',accessToken:token,body:JSON.stringify(args||{})})}
  // Changement de mot de passe : on vérifie l'ancien, puis on enregistre le nouveau
  // Changement de mot de passe. Si le compte est protégé par un code (MFA), Supabase exige une session « AAL2 » :
  // on demande alors le code à 6 chiffres, on le vérifie, puis on réessaie avec la session renforcée.
  async function changerMotDePasse(email,ancien,nouveau,codeMfa){
    const d=await signIn(email,ancien);
    saveSession(d);
    try{ await updatePassword(d.access_token,nouveau); }
    catch(e){
      if(!/AAL2|MFA|multi-?factor/i.test(String(e.message)))throw e;
      if(!codeMfa){const err=new Error('MFA_REQUIRED');err.mfaRequis=true;throw err}
      const f=await listFactors();
      const facteur=(f.all||[]).find(x=>x.factor_type==='totp'&&x.status==='verified');
      if(!facteur)throw e;
      const ch=await challengeFactor(facteur.id);
      await verifyFactor(facteur.id,ch.id,codeMfa);
      await updatePassword(getSession().access_token,nouveau);
    }
    return getSession()||d;
  }
  async function resetPassword(email){return request('/auth/v1/recover',{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase()})})}
  async function updatePassword(token,newPassword){if(jetonTel(token)||(getSession()?.user?.user_metadata?.telephone))return changerCodeTel(token,newPassword);return request('/auth/v1/user',{method:'PUT',accessToken:token,body:JSON.stringify({password:newPassword})})}
  async function getProfile(userId,token){const rows=await request('/rest/v1/profiles?select=id,role,business_id,business_name&user_id=eq.'+encodeURIComponent(userId)+'&limit=1',{method:'GET',accessToken:token,headers:{Accept:'application/json'}});return Array.isArray(rows)?rows[0]||null:null}
  async function listFactors(){const s=await ensureFreshSession();if(!s?.access_token)throw new Error('AUTH_REQUIRED');const u=await request('/auth/v1/user',{method:'GET',accessToken:s.access_token});return{all:u?.factors||[]}}
  function aalOf(t){try{return JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).aal||'aal1'}catch(_){return 'aal1'}}
  async function enrollTotp(name='EvoBuskin '+Date.now()){const s=await ensureFreshSession();if(!s?.access_token)throw new Error('AUTH_REQUIRED');return request('/auth/v1/factors',{method:'POST',accessToken:s.access_token,body:JSON.stringify({factor_type:'totp',friendly_name:name})})}
  async function challengeFactor(id){const s=await ensureFreshSession();return request('/auth/v1/factors/'+encodeURIComponent(id)+'/challenge',{method:'POST',accessToken:s.access_token,body:'{}'})}
  async function verifyFactor(id,challengeId,code){const s=await ensureFreshSession();const d=await request('/auth/v1/factors/'+encodeURIComponent(id)+'/verify',{method:'POST',accessToken:s.access_token,body:JSON.stringify({challenge_id:challengeId,code:String(code).replace(/\s/g,'')})});if(d?.access_token)saveSession(d);return d}
  async function requirePatronMfa(){const s=await ensureFreshSession();if(!s?.access_token)throw new Error('AUTH_REQUIRED');const f=await listFactors();const verified=(f?.all||[]).find(x=>x.factor_type==='totp'&&x.status==='verified');if(!verified)return{enrolled:false,aal2:false,factors:f};if(aalOf(s.access_token)==='aal2')return{enrolled:true,aal2:true,factor:verified,factors:f};const challenge=await challengeFactor(verified.id);return{enrolled:true,aal2:false,factor:verified,challenge,factors:f}}
  async function signOut(){const s=getSession();if(s?.access_token&&configure()){try{await request('/auth/v1/logout',{method:'POST',accessToken:s.access_token})}catch(_){}}clearSession()}
  window.addEventListener('online',()=>{if(getSession()?.refresh_token)ensureFreshSession().catch(()=>{})});
  return{reseauDe,changerNumero,configure,signUp,signIn,estTel,emailTech,normaliserNumero,formaterNumero,identifiant,affichage,signUpTel,recupDebut,recupFin,emailDebut,emailConfirmer,rpcPublic,rpcAvecJeton,changerMotDePasse,resetPassword,updatePassword,getProfile,signOut,getSession,clearSession,refreshSession,ensureFreshSession,listFactors,enrollTotp,challengeFactor,verifyFactor,requirePatronMfa}
})();
window.Auth=Auth;
