#!/usr/bin/env node
'use strict';

/**
 * liste-pages.js
 *
 * Construit la liste des pages a tester et l'affiche, separee par des
 * virgules (format de la variable A11Y_URL lue par les kits).
 *
 * Variables lues :
 *   A11Y_URLS          pages separees par des espaces : chemins du site local
 *                      (/contact.html) ou adresses completes (https://...)
 *   A11Y_SITEMAP       facultatif : plan XML du site (/sitemap.xml ou https://...)
 *   A11Y_MAX_PAGES     nombre maximum de pages prises dans le sitemap (30 par defaut)
 *   A11Y_EXPLORER      true : suit les liens du site depuis les pages de A11Y_URLS
 *   A11Y_MAX_EXPLOREES nombre maximum de pages trouvees par l'exploration (200 par defaut)
 *   A11Y_EXCLURE       liens que l'exploration ne suit pas, separes par des espaces,
 *                      en plus des deconnexions et suppressions
 *   A11Y_ECHANTILLON   part des pages trouvees (sitemap, exploration) qui est testee,
 *                      en pourcentage (100 par defaut), tiree par CI_PIPELINE_ID
 *   A11Y_BASE          adresse du site local (http://localhost:3000)
 *
 * Les journaux vont sur la sortie d'erreur : la sortie standard est la liste.
 */

const base = (process.env.A11Y_BASE || 'http://localhost:3000').replace(/\/$/, '');
const entier = (texte, defaut) => Math.max(1, parseInt(texte || String(defaut), 10) || defaut);
const max = entier(process.env.A11Y_MAX_PAGES, 30);
const maxExplorees = entier(process.env.A11Y_MAX_EXPLOREES, 200);
const echantillon = Math.min(100, entier(process.env.A11Y_ECHANTILLON, 100));
const enListe = (texte) => (texte || '').split(/[\s,]+/).filter(Boolean);
const complete = (adresse) => (adresse.startsWith('/') ? base + adresse : adresse);
// Cookies recus du site, renvoyes a chaque requete comme le ferait le navigateur : un site pose
// souvent son cookie sur la redirection de la premiere requete, et sans lui chaque requete
// repartirait de cette redirection. Ranges par site, comme dans un navigateur : le cookie d'un
// site ne part pas vers un autre.
const cookiesParSite = new Map();
const MAX_REDIRECTIONS = 10;
// Page qu'atteint chaque adresse lue, redirections suivies.
const atteintes = new Map();

function cookiesDu(url) {
  const site = new URL(url).origin;
  if (!cookiesParSite.has(site)) cookiesParSite.set(site, new Map());
  return cookiesParSite.get(site);
}

function garderCookies(reponse, url) {
  const cookies = cookiesDu(url);
  for (const ligne of reponse.headers.getSetCookie()) {
    const [nom, ...valeur] = ligne.split(';')[0].split('=');
    if (nom.trim()) cookies.set(nom.trim(), valeur.join('=').trim());
  }
}

// Lit une adresse en suivant ses redirections une a une, cookies compris. La reponse finale
// porte l'adresse de la page atteinte (reponse.url), base des liens relatifs.
async function lire(adresse) {
  let url = adresse;
  for (let redirections = 0; ; redirections += 1) {
    const enTetes = {};
    const cookies = cookiesDu(url);
    if (cookies.size > 0) {
      enTetes.Cookie = [...cookies].map(([nom, valeur]) => `${nom}=${valeur}`).join('; ');
    }
    const reponse = await fetch(url, { headers: enTetes, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    garderCookies(reponse, url);
    const vers = reponse.headers.get('location');
    if (reponse.status < 300 || reponse.status >= 400 || !vers) {
      Object.defineProperty(reponse, 'url', { value: url });
      atteintes.set(adresse, url);
      atteintes.set(url, url);
      return reponse;
    }
    if (redirections >= MAX_REDIRECTIONS) {
      throw new Error(`plus de ${MAX_REDIRECTIONS} redirections : ${adresse}`);
    }
    url = new URL(vers, url).href;
  }
}

// Page qu'atteint une adresse ; l'adresse elle-meme si le site ne repond pas.
async function pageAtteinte(adresse) {
  if (!atteintes.has(adresse)) {
    try {
      await (await lire(adresse)).body?.cancel();
    } catch (erreur) {
      return adresse;
    }
  }
  return atteintes.get(adresse);
}

// Pages du sitemap et de l'exploration, sans celles qui menent a une page deja retenue :
// des adresses qui redirigent vers la meme page, /a.html et /a par exemple, ne la font
// tester qu'une fois. Les pages de urls sont toujours testees.
async function sansDoublons(pages, trouvees) {
  const retenues = new Set();
  for (const page of pages) retenues.add(await pageAtteinte(page));
  const autres = [];
  for (const page of new Set(trouvees)) {
    if (pages.includes(page)) continue;
    const atteinte = await pageAtteinte(page);
    if (retenues.has(atteinte)) continue;
    retenues.add(atteinte);
    autres.push(page);
  }
  return autres;
}

// Pages d'un sitemap, y compris d'un index de sitemaps (un niveau).
async function lireSitemap(adresse, local, profondeur = 0) {
  const reponse = await lire(adresse);
  if (!reponse.ok) throw new Error(`sitemap illisible (${reponse.status}) : ${adresse}`);
  const xml = await reponse.text();
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  if (/<sitemapindex/i.test(xml) && profondeur === 0) {
    const pages = [];
    for (const sous of locs) {
      if (pages.length >= max) break;
      pages.push(...await lireSitemap(local ? versLocal(sous) : sous, local, 1));
    }
    return pages;
  }
  return locs.map((l) => (local ? versLocal(l) : l));
}

// Un sitemap servi en local cite souvent le domaine de production :
// on garde le chemin et on teste la page sur le serveur local.
function versLocal(adresse) {
  try {
    const u = new URL(adresse);
    return base + u.pathname + u.search;
  } catch (e) {
    return complete(adresse);
  }
}

/* ------------------------------------------------------------------ */
/* Exploration                                                         */
/* ------------------------------------------------------------------ */

// Liens jamais suivis : ceux qui suppriment quelque chose ou deconnectent, sous toutes leurs
// formes (deconnexion, deconnecte, deconnecter, accentuees ou non).
const DANGEREUX = /(d(e|é|%C3%A9)conne(x|ct)|logout|log-out|logoff|log-off|signout|sign-out|supprimer|suppression|delete|remove)/i;
// Fichiers, que les kits n'analysent pas.
const FICHIER = /\.(pdf|zip|gz|tar|7z|rar|docx?|xlsx?|pptx?|odt|ods|odp|csv|json|xml|txt|rtf|png|jpe?g|gif|svg|webp|ico|mp3|mp4|webm|avi|mov|woff2?|ttf|eot|js|css)$/i;

// Les liens <a href> d'une page, en adresses completes, sans ancre.
function liens(html, adressePage) {
  return [...html.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map((m) => (m[1] ?? m[2] ?? m[3]).replace(/&amp;/g, '&').trim())
    .map((href) => {
      try {
        const u = new URL(href, adressePage);
        u.hash = '';
        return u;
      } catch (e) {
        return null;
      }
    })
    .filter(Boolean);
}

// Parcours en largeur depuis les pages de depart, sur leurs seuls sites.
// Ne compte que les pages HTML qui repondent ; un lien casse est passe.
async function explorer(depart, exclusions) {
  const sites = new Set(depart.map((d) => new URL(d).origin));
  const suivable = (u) => sites.has(u.origin) && /^https?:$/.test(u.protocol) && !FICHIER.test(u.pathname)
    && !DANGEREUX.test(u.pathname + u.search) && !exclusions.some((e) => (u.pathname + u.search).includes(e));
  const vues = new Set(depart);
  const comptees = new Set();
  const file = [...depart];
  const trouvees = [];
  let limite = false;
  while (file.length > 0) {
    if (trouvees.length >= maxExplorees) {
      limite = true;
      break;
    }
    const adresse = file.shift();
    let reponse;
    try {
      reponse = await lire(adresse);
    } catch (erreur) {
      continue;
    }
    if (!reponse.ok || !/text\/html/i.test(reponse.headers.get('content-type') || '')) continue;
    // La page atteinte, redirections suivies : des liens qui menent tous a la meme page, vers
    // l'accueil ou la connexion par exemple, ne la font tester qu'une fois.
    const atteinte = reponse.url;
    if (comptees.has(atteinte)) continue;
    comptees.add(atteinte);
    vues.add(atteinte);
    trouvees.push(depart.includes(adresse) ? adresse : atteinte);
    liens(await reponse.text(), reponse.url).filter(suivable).forEach((u) => {
      const lien = u.href;
      if (!vues.has(lien)) {
        vues.add(lien);
        file.push(lien);
      }
    });
  }
  console.error(`Exploration : ${trouvees.length} page(s) trouvee(s) depuis ${depart.join(' ')}`
    + (limite ? `, limite de ${maxExplorees} page(s) atteinte (max_explorees)` : ''));
  return trouvees;
}

/* ------------------------------------------------------------------ */
/* Echantillon                                                         */
/* ------------------------------------------------------------------ */

// Generateur pseudo-aleatoire (mulberry32), graine tiree du texte du tirage :
// le meme pipeline tire les memes pages, dans les deux kits et a chaque relance.
function hasard(tirage) {
  let graine = [...String(tirage)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 2166136261);
  return () => {
    graine = (graine + 0x6D2B79F5) >>> 0;
    let t = graine;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tire une part des pages, arrondie au-dessus, et les rend dans leur ordre.
function tirer(pages, tirage) {
  if (echantillon >= 100 || pages.length === 0) return pages;
  const aleatoire = hasard(tirage);
  const melangees = [...pages].sort();
  for (let i = melangees.length - 1; i > 0; i -= 1) {
    const j = Math.floor(aleatoire() * (i + 1));
    [melangees[i], melangees[j]] = [melangees[j], melangees[i]];
  }
  const gardees = new Set(melangees.slice(0, Math.ceil((pages.length * echantillon) / 100)));
  console.error(`Echantillon : ${gardees.size} page(s) sur ${pages.length} (${echantillon} %), tirage ${tirage}`);
  return pages.filter((p) => gardees.has(p));
}

(async () => {
  const pages = enListe(process.env.A11Y_URLS).map(complete);
  const trouvees = [];
  const sitemap = (process.env.A11Y_SITEMAP || '').trim();
  if (sitemap) {
    const local = sitemap.startsWith('/');
    const lues = await lireSitemap(complete(sitemap), local);
    trouvees.push(...lues.slice(0, max));
    if (lues.length > max) {
      console.error(`Sitemap : ${lues.length} pages trouvees, seules les ${max} premieres sont gardees (A11Y_MAX_PAGES).`);
    }
  }
  if (process.env.A11Y_EXPLORER === 'true') {
    if (pages.length === 0) {
      console.error('Exploration impossible : renseignez dans urls au moins une page de depart.');
      process.exit(1);
    }
    trouvees.push(...await explorer(pages, enListe(process.env.A11Y_EXCLURE)));
  }
  const tirage = process.env.CI_PIPELINE_ID || String(Date.now());
  const autres = await sansDoublons(pages, trouvees);
  const uniques = [...new Set([...pages, ...tirer(autres, tirage)])];
  if (uniques.length === 0) {
    console.error('Aucune page a tester : renseignez urls ou sitemap.');
    process.exit(1);
  }
  console.log(uniques.join(','));
})().catch((erreur) => {
  console.error(`Liste des pages impossible : ${erreur.message}`);
  process.exit(1);
});
