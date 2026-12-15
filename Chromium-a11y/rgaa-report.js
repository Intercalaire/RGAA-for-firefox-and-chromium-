#!/usr/bin/env node
'use strict';

/**
 * rgaa-report.js
 *
 * Relit un rapport JSON au format pa11y et regroupe les anomalies
 * par thematique et par critere du RGAA 4.1.
 *
 * Usage :
 *   node rgaa-report.js [chemin/vers/a11y-report.json] [--json fichier.json] [--junit fichier.xml]
 *                       [--html fichier.html] [--txt fichier.txt]
 *                       [--seuil pourcentage] [--strict] [--code]
 *   node rgaa-report.js Chromium=pa11y-report.json Firefox=a11y-report.json [options]
 *   Nom=chemin : rapport fusionne des kits, chaque anomalie avec ses navigateurs ;
 *             un rapport absent est passe, l'absence de tous est une panne. Le
 *             rapport HTML donne aussi le seuil que chaque kit n'atteint pas, lu
 *             dans le rgaa-summary.json que le kit a ecrit a cote de son rapport
 *   --junit : rapport JUnit, une ligne par page, en echec si elle a des erreurs
 *   --html  : rapport HTML autonome, une section par page avec chacune de ses anomalies
 *   --txt   : recapitulatif detaille en texte, chaque anomalie avec sa page et son message
 *   --seuil : taux global RGAA (0 a 100), criteres valides sur criteres
 *             applicables, a partir duquel le resultat est valide, erreurs comprises
 *   --code  : sortie 2 s'il reste des erreurs apres les resultats ecartes et
 *             que le seuil n'est pas atteint, 0 sinon
 *
 * Rappel important : il s'agit d'une TRADUCTION des regles WCAG remontees par
 * pa11y vers la nomenclature RGAA, pas d'un audit RGAA. Les outils automatiques
 * ne couvrent qu'une partie des 106 criteres du referentiel.
 */

const fs = require('fs');
const path = require('path');

/* ------------------------------------------------------------------ */
/* 1. Thematiques du RGAA 4.1                                          */
/* ------------------------------------------------------------------ */

const THEMATIQUES = {
  1: 'Images',
  2: 'Cadres',
  3: 'Couleurs',
  4: 'Multimédia',
  5: 'Tableaux',
  6: 'Liens',
  7: 'Scripts',
  8: 'Éléments obligatoires',
  9: 'Structuration de l\'information',
  10: 'Présentation de l\'information',
  11: 'Formulaires',
  12: 'Navigation',
  13: 'Consultation'
};

/* ------------------------------------------------------------------ */
/* 2. Correspondance regle axe -> critere RGAA                         */
/* ------------------------------------------------------------------ */

const AXE_VERS_RGAA = {
  // 1. Images
  'image-alt': '1.1',
  'input-image-alt': '1.1',
  'area-alt': '1.1',
  'role-img-alt': '1.1',
  'svg-img-alt': '1.1',
  'object-alt': '1.1',
  'image-redundant-alt': '1.2',
  'server-side-image-map': '7.3',

  // 2. Cadres
  'frame-title': '2.1',
  'frame-title-unique': '2.2',
  'frame-tested': '2.1',

  // 3. Couleurs
  'color-contrast': '3.2',
  'color-contrast-enhanced': '3.2',
  'link-in-text-block': '10.6',

  // 4. Multimedia
  'video-caption': '4.3',
  'audio-caption': '4.1',
  'no-autoplay-audio': '4.10',

  // 5. Tableaux
  'td-headers-attr': '5.7',
  'th-has-data-cells': '5.7',
  'table-fake-caption': '5.4',
  'table-duplicate-name': '5.4',
  'scope-attr-valid': '5.7',
  'empty-table-header': '5.6',
  'td-has-header': '5.7',
  'layout-table': '5.8',

  // 6. Liens
  'link-name': '6.2',
  'identical-links-same-purpose': '6.1',

  // 7. Scripts
  'aria-allowed-attr': '7.1',
  'aria-allowed-role': '7.1',
  'aria-command-name': '7.1',
  'aria-hidden-body': '7.1',
  'aria-hidden-focus': '7.1',
  'aria-input-field-name': '7.1',
  'aria-meter-name': '7.1',
  'aria-progressbar-name': '7.1',
  'aria-required-attr': '7.1',
  'aria-required-children': '7.1',
  'aria-required-parent': '7.1',
  'aria-roledescription': '7.1',
  'aria-roles': '7.1',
  'aria-toggle-field-name': '7.1',
  'aria-tooltip-name': '7.1',
  'aria-valid-attr': '7.1',
  'aria-valid-attr-value': '7.1',
  'aria-prohibited-attr': '7.1',
  'aria-dialog-name': '7.1',
  'aria-text': '7.1',
  'nested-interactive': '7.1',
  'scrollable-region-focusable': '7.3',
  'blink': '13.8',
  'marquee': '13.8',

  // 8. Elements obligatoires
  'html-has-lang': '8.3',
  'html-lang-valid': '8.4',
  'html-xml-lang-mismatch': '8.4',
  'valid-lang': '8.8',
  'document-title': '8.5',
  'duplicate-id': '8.2',
  'duplicate-id-active': '8.2',
  'duplicate-id-aria': '8.2',

  // 9. Structuration
  'heading-order': '9.1',
  'empty-heading': '9.1',
  'page-has-heading-one': '9.1',
  'list': '9.3',
  'listitem': '9.3',
  'definition-list': '9.3',
  'dlitem': '9.3',
  'p-as-heading': '9.1',

  // 10. Presentation
  'meta-viewport': '10.4',
  'meta-viewport-large': '10.4',
  'avoid-inline-spacing': '10.12',
  'focus-order-semantics': '10.7',

  // 11. Formulaires
  'label': '11.1',
  'label-title-only': '11.1',
  'form-field-multiple-labels': '11.1',
  'select-name': '11.1',
  'input-button-name': '11.9',
  'button-name': '11.9',
  'autocomplete-valid': '11.13',
  'aria-required-children-form': '11.1',

  // 12. Navigation
  'bypass': '12.7',
  'skip-link': '12.7',
  'region': '12.6',
  'landmark-one-main': '12.6',
  'landmark-banner-is-top-level': '12.6',
  'landmark-complementary-is-top-level': '12.6',
  'landmark-contentinfo-is-top-level': '12.6',
  'landmark-main-is-top-level': '12.6',
  'landmark-no-duplicate-banner': '12.6',
  'landmark-no-duplicate-contentinfo': '12.6',
  'landmark-no-duplicate-main': '12.6',
  'landmark-unique': '12.6',
  'tabindex': '12.8',
  'accesskeys': '12.10',

  // Tests bonus (tests-bonus.js)
  'kit-focus-visible': '10.7',
  'kit-lien-vague': '6.1',
  'kit-alt-suspect': '1.3',
  'kit-titres-sauts': '9.1',
  'kit-piege-clavier': '12.9',
  'kit-reflow-320': '10.11',
  'kit-lien-evitement': '12.7',
  'kit-clic-sans-clavier': '7.3',
  'kit-image-decorative': '1.2',
  'kit-svg-ambigu': '1.2',
  'kit-alt-long': '1.3',
  'kit-alt-redondant': '1.3',
  'kit-alt-identique': '1.3',
  'kit-captcha': '1.5',
  'kit-description-absente': '1.6',
  'kit-legende': '1.9',
  'kit-contraste-image': '3.2',
  'kit-contraste-composant': '3.3',
  'kit-doctype': '8.1',
  'kit-presentation-html': '10.1',
  'kit-structure': '9.2',
  'kit-fausse-liste': '9.3',
  'kit-tableau-resume': '5.1',
  'kit-tableau-titre': '5.4',
  'kit-tableau-mise-en-forme': '5.8',
  'kit-cadre-titre': '2.2',
  'kit-sens-lecture': '8.10',
  'kit-groupe-champs': '11.5',
  'kit-groupe-legende': '11.6',
  'kit-obligatoire': '11.10',
  'kit-autocomplete': '11.13',
  'kit-document': '13.3',
  'kit-emoji': '13.5',
  'kit-titre-h1': '9.1',
  'kit-titre-vide': '9.1',
  'kit-reperes': '12.6',
  'kit-tabindex': '12.8',
  'kit-motif-aria': '7.1',
  'kit-motif-clavier': '7.3',
  'kit-clavier-composant': '7.3',
  'kit-intitule-lien': '6.1',
  'kit-intitule-composant': '7.1',
  'kit-intitule-bouton': '11.9',
  'kit-intitule-champ': '11.2',
  'kit-optgroup': '11.8',
  'kit-etiquette-accolee': '11.4',
  'kit-media-controles': '4.11',
  'kit-mouvement': '13.8',
  'kit-nouvelle-fenetre': '13.2',
  'kit-systemes-navigation': '12.1',
  'kit-menu-place': '12.2',
  'kit-plan-site': '12.4',
  'kit-moteur-recherche': '12.5',
  'kit-titre-page': '8.6',
  'kit-forme-position': '10.9',
  'kit-couleur-texte': '3.1',
  'kit-format-saisie': '11.10',
  'kit-survol-seul': '10.14',
  'kit-raccourci': '12.10',
  'kit-changement-contexte': '7.4',
  'kit-zoom-200': '10.4',
  'kit-plan-lien-casse': '12.3',
  'kit-son-auto': '4.10',
  'kit-orientation': '13.9',
  'kit-couleurs-css': '10.5',
  'kit-presentation': '8.9',
  'kit-contenu-survol': '10.13',
  'kit-media-transcription': '4.1',
  'kit-media-identifiable': '4.7',
  'kit-changement-langue': '8.7',
  'kit-message-statut': '7.5',
  'kit-espacement': '10.12',

  // 13. Consultation
  'meta-refresh': '13.1',
  'meta-refresh-no-exceptions': '13.1'
};

/* ------------------------------------------------------------------ */
/* 3. Correspondance critere de succes WCAG -> critere RGAA            */
/*    (utilisee pour les codes HTML_CodeSniffer, qui contiennent       */
/*     le numero du critere WCAG, par exemple ...Guideline1_1.1_1_1)   */
/* ------------------------------------------------------------------ */

const WCAG_VERS_RGAA = {
  '1.1.1': '1.1',
  '1.2.1': '4.1',
  '1.2.2': '4.3',
  '1.2.3': '4.1',
  '1.2.4': '4.3',
  '1.2.5': '4.5',
  '1.3.1': '9.1',
  '1.3.2': '10.3',
  '1.3.3': '10.9',
  '1.3.4': '10.11',
  '1.3.5': '11.13',
  '1.4.1': '3.1',
  '1.4.2': '4.10',
  '1.4.3': '3.2',
  '1.4.4': '10.4',
  '1.4.5': '1.8',
  '1.4.10': '10.11',
  '1.4.11': '3.3',
  '1.4.12': '10.12',
  '1.4.13': '10.13',
  '2.1.1': '7.3',
  '2.1.2': '12.9',
  '2.2.1': '13.1',
  '2.2.2': '13.8',
  '2.4.1': '12.7',
  '2.4.2': '8.5',
  '2.4.3': '12.8',
  '2.4.4': '6.1',
  '2.4.5': '12.1',
  '2.4.6': '9.1',
  '2.4.7': '10.7',
  '2.5.3': '11.2',
  '3.1.1': '8.3',
  '3.1.2': '8.7',
  '3.2.1': '7.4',
  '3.2.2': '7.4',
  '3.2.3': '12.2',
  '3.2.4': '11.3',
  '3.3.1': '11.10',
  '3.3.2': '11.1',
  '3.3.3': '11.10',
  '3.3.4': '11.10',
  '4.1.1': '8.2',
  '4.1.2': '7.1',
  '4.1.3': '7.5'
};

/* ------------------------------------------------------------------ */
/* 4. Libelles des criteres RGAA les plus frequents                    */
/* ------------------------------------------------------------------ */

const LIBELLES_CRITERES = {
  '1.1': 'Chaque image porteuse d\'information a-t-elle une alternative textuelle ?',
  '1.2': 'Chaque image de décoration est-elle correctement ignorée ?',
  '1.3': 'L\'alternative textuelle de chaque image porteuse d\'information est-elle pertinente ?',
  '1.4': 'L\'alternative d\'une image CAPTCHA permet-elle d\'en identifier la nature et la fonction ?',
  '1.5': 'Chaque CAPTCHA a-t-il une solution d\'accès alternatif ?',
  '1.6': 'Chaque image porteuse d\'information a-t-elle, si nécessaire, une description détaillée ?',
  '1.9': 'Chaque légende d\'image est-elle correctement reliée à l\'image ?',
  '1.8': 'Chaque image texte est-elle remplacée par du texte stylé ?',
  '2.1': 'Chaque cadre a-t-il un titre de cadre ?',
  '2.2': 'Le titre de chaque cadre est-il pertinent ?',
  '3.1': 'L\'information ne doit pas être donnée uniquement par la couleur.',
  '3.2': 'Le contraste entre le texte et son arrière-plan est-il suffisant ?',
  '3.3': 'Les couleurs des éléments d\'interface sont-elles suffisamment contrastées ?',
  '4.1': 'Chaque média temporel a-t-il, si nécessaire, une transcription ou une audiodescription ?',
  '4.3': 'Chaque média temporel pré-enregistré a-t-il des sous-titres synchronisés ?',
  '5.1': 'Chaque tableau de données complexe a-t-il un résumé ?',
  '4.5': 'Chaque média temporel a-t-il, si nécessaire, une audiodescription synchronisée ?',
  '4.11': 'La consultation de chaque média temporel est-elle contrôlable par le clavier et la souris ?',
  '4.7': 'Chaque média temporel est-il clairement identifiable ?',
  '4.10': 'Chaque son déclenché automatiquement est-il contrôlable ?',
  '5.3': 'Un tableau de mise en forme reste-t-il compréhensible en linéarisant ?',
  '5.4': 'Chaque tableau de données a-t-il un titre ?',
  '5.6': 'Les en-têtes de colonnes et de lignes sont-ils correctement déclarés ?',
  '5.7': 'La technique de liaison entre cellules et en-têtes est-elle pertinente ?',
  '5.8': 'Un tableau de mise en forme n\'utilise-t-il aucun élément propre aux tableaux de données ?',
  '6.1': 'Chaque lien est-il explicite ?',
  '6.2': 'Chaque lien a-t-il un intitulé ?',
  '7.1': 'Chaque script est-il compatible avec les technologies d\'assistance ?',
  '7.3': 'Chaque script est-il contrôlable par le clavier et la souris ?',
  '7.4': 'Chaque script qui change le contexte prévient-il l\'utilisateur ?',
  '7.5': 'Les messages de statut sont-ils correctement restitués ?',
  '8.1': 'Chaque page web est-elle définie par un type de document ?',
  '8.2': 'Le code source est-il valide selon le type de document ?',
  '8.3': 'La langue par défaut est-elle présente ?',
  '8.4': 'Le code de langue est-il pertinent ?',
  '8.5': 'Chaque page a-t-elle un titre de page ?',
  '8.6': 'Le titre de chaque page est-il pertinent ?',
  '8.7': 'Les changements de langue sont-ils indiqués dans le code ?',
  '8.8': 'Le code de langue de chaque changement de langue est-il valide et pertinent ?',
  '9.1': 'L\'information est-elle structurée par des titres pertinents ?',
  '8.9': 'Les balises sont-elles utilisées autrement qu\'à des fins de présentation ?',
  '8.10': 'Les changements du sens de lecture sont-ils signalés ?',
  '9.2': 'La structure du document est-elle cohérente ?',
  '9.3': 'Chaque liste est-elle correctement structurée ?',
  '10.1': 'Des feuilles de styles sont-elles utilisées pour contrôler la présentation ?',
  '10.3': 'L\'information reste-t-elle compréhensible sans les feuilles de style ?',
  '10.4': 'Le texte reste-t-il lisible à 200 % de zoom ?',
  '10.5': 'Les couleurs de fond et de texte sont-elles déclarées ensemble ?',
  '10.6': 'Chaque lien dont la nature n\'est pas évidente est-il visible par rapport au texte ?',
  '10.7': 'La prise de focus est-elle visible ?',
  '10.9': 'L\'information n\'est-elle pas donnée uniquement par la forme, la taille ou la position ?',
  '10.11': 'Le contenu est-il présentable sans défilement bidirectionnel ?',
  '10.12': 'Les propriétés d\'espacement du texte sont-elles redéfinissables ?',
  '10.14': 'Les contenus additionnels apparaissant via CSS sont-ils visibles au clavier ?',
  '10.13': 'Les contenus additionnels au survol sont-ils contrôlables ?',
  '11.1': 'Chaque champ de formulaire a-t-il une étiquette ?',
  '11.2': 'Chaque étiquette associée à un champ est-elle pertinente ?',
  '11.3': 'Les étiquettes des champs de même fonction sont-elles cohérentes ?',
  '11.4': 'Chaque étiquette de champ et son champ sont-ils accolés ?',
  '11.5': 'Les champs de même nature sont-ils regroupés, si nécessaire ?',
  '11.6': 'Chaque regroupement de champs a-t-il une légende ?',
  '11.8': 'Les items de même nature d\'une liste de choix sont-ils regroupés de manière pertinente ?',
  '11.9': 'L\'intitulé de chaque bouton est-il pertinent ?',
  '11.10': 'Le contrôle de saisie est-il utilisé de manière pertinente ?',
  '11.13': 'La saisie peut-elle être complétée automatiquement ?',
  '12.1': 'Chaque ensemble de pages a-t-il deux systèmes de navigation ?',
  '12.2': 'Le menu et les barres de navigation sont-ils toujours à la même place ?',
  '12.4': 'La page plan du site est-elle atteignable de manière identique ?',
  '12.5': 'Le moteur de recherche est-il atteignable de manière identique ?',
  '12.3': 'La page « plan du site » est-elle pertinente ?',
  '12.6': 'Les zones de regroupement de contenus sont-elles atteignables ?',
  '12.7': 'Un lien d\'évitement est-il présent en début de page ?',
  '12.8': 'L\'ordre de tabulation est-il cohérent ?',
  '12.9': 'La navigation ne contient-elle aucun piège au clavier ?',
  '12.10': 'Les raccourcis clavier sont-ils contrôlables ?',
  '13.1': 'L\'utilisateur garde-t-il le contrôle des limites de temps ?',
  '13.2': 'L\'ouverture d\'une nouvelle fenêtre est-elle déclenchée par une action de l\'utilisateur ?',
  '13.3': 'Chaque document bureautique en téléchargement a-t-il, si nécessaire, une version accessible ?',
  '13.5': 'Chaque contenu cryptique (art ASCII, émoticône...) a-t-il une alternative ?',
  '13.8': 'Les contenus en mouvement sont-ils contrôlables ?',
  '13.9': 'Le contenu est-il consultable quelle que soit l\'orientation de l\'écran ?'
};

/* ------------------------------------------------------------------ */
/* 4 bis. Exceptions pour certaines techniques HTML_CodeSniffer        */
/*        Un meme critere WCAG peut couvrir plusieurs thematiques      */
/*        RGAA ; la technique employee permet de trancher.             */
/*        La cle est le fragment de technique present dans le code     */
/*        (par exemple "H64" dans ...2_4_1.H64.1).                     */
/* ------------------------------------------------------------------ */

const TECHNIQUES_VERS_RGAA = {
  H64: '2.1',   // titre de cadre (iframe), et non lien d'evitement
  H67: '1.2',   // image decorative (alt vide) avec un title
  H63: '5.7',   // attribut scope dans un tableau
  H43: '5.7',   // liaison headers / id
  H39: '5.4',   // caption de tableau
  H73: '5.4',   // attribut summary
  H44: '11.1',  // label associe a un champ
  H71: '11.6',  // fieldset sans legend
  F92: '5.8',   // role presentation sur un element qui garde une semantique (tableau)
  F68: '11.1',  // champ de formulaire sans etiquette
  H65: '11.1',  // title sur un champ sans label
  H32: '7.4',   // formulaire sans bouton d'envoi : changement de contexte a la saisie
  H30: '6.2',   // intitule de lien
  H25: '8.5',   // titre de page
  H57: '8.3',   // langue par defaut
  H42: '9.1',   // titres de section
  H48: '9.3',   // listes
  F40: '13.1',  // rafraichissement automatique
  F41: '13.1'   // redirection automatique
};

/* ------------------------------------------------------------------ */
/* 4 ter. Technique H91 de HTML_CodeSniffer                            */
/*        Elle verifie le nom accessible de tout element interactif,   */
/*        et passe par le WCAG 4.1.2 (critere 7.1). Le sous-type       */
/*        present dans le code indique la vraie thematique RGAA.       */
/* ------------------------------------------------------------------ */

const H91_VERS_RGAA = [
  ['.H91.A.', '6.2'],         // lien sans intitule
  ['.H91.Button', '11.9'],    // bouton sans intitule
  ['.H91.Fieldset', '11.6'],  // regroupement sans legende
  ['.H91.Input', '11.1'],     // champ de saisie sans etiquette
  ['.H91.Select', '11.1'],    // liste deroulante sans etiquette
  ['.H91.Textarea', '11.1']   // zone de texte sans etiquette
];

/* ------------------------------------------------------------------ */
/* 5. Resolution d'une anomalie vers un critere RGAA                   */
/* ------------------------------------------------------------------ */

function resoudreCritere(anomalie) {
  const code = String(anomalie.code || '');

  // Cas 1 : regle axe (code court, sans point, du type "image-alt")
  if (AXE_VERS_RGAA[code]) {
    return { critere: AXE_VERS_RGAA[code], source: 'axe' };
  }

  // Cas 2 : technique H91, classee selon le type d'element
  const h91 = H91_VERS_RGAA.find(([motif]) => code.includes(motif));
  if (h91) {
    return { critere: h91[1], source: 'technique H91' };
  }

  // Cas 3 : technique HTML_CodeSniffer connue (prioritaire sur le WCAG seul)
  const technique = code.match(/\.((?:H|F|G|SCR|ARIA)\d+)(?:[.,]|$)/);
  if (technique && technique[1] === 'F92' && !/^<table/i.test(anomalie.context || '')) {
    return { critere: '7.1', source: 'technique F92' };
  }
  if (technique && TECHNIQUES_VERS_RGAA[technique[1]]) {
    return {
      critere: TECHNIQUES_VERS_RGAA[technique[1]],
      source: `technique ${technique[1]}`
    };
  }

  // Cas 4 : code HTML_CodeSniffer, on extrait le critere WCAG (ex. 1_1_1)
  const correspondance = code.match(/\.(\d+)_(\d+)_(\d+)(?:\.|$)/);
  if (correspondance) {
    const wcag = `${correspondance[1]}.${correspondance[2]}.${correspondance[3]}`;
    if (WCAG_VERS_RGAA[wcag]) {
      return { critere: WCAG_VERS_RGAA[wcag], source: `WCAG ${wcag}` };
    }
    return { critere: null, source: `WCAG ${wcag}` };
  }

  return { critere: null, source: anomalie.runner || 'inconnu' };
}

/* ------------------------------------------------------------------ */
/* 6. Lecture du rapport pa11y                                         */
/* ------------------------------------------------------------------ */

function lireRapport(chemin) {
  if (!fs.existsSync(chemin)) {
    console.error(`Rapport introuvable : ${chemin}`);
    console.error('Lancez d\'abord le test d\'accessibilite, puis relancez ce script.');
    process.exit(1);
  }

  let brut;
  try {
    brut = JSON.parse(fs.readFileSync(chemin, 'utf8'));
  } catch (erreur) {
    console.error(`Le fichier ${chemin} n'est pas un JSON valide : ${erreur.message}`);
    process.exit(1);
  }

  // pa11y-ci : { total, passes, errors, results: { url: [anomalies] } }
  // pa11y simple : [anomalies]
  const anomalies = [];

  if (Array.isArray(brut)) {
    brut.forEach((a) => anomalies.push({ ...a, url: '(page unique)' }));
  } else if (brut.results && typeof brut.results === 'object') {
    Object.entries(brut.results).forEach(([url, liste]) => {
      (liste || []).forEach((a) => anomalies.push({ ...a, url }));
    });
  } else {
    console.error('Structure de rapport non reconnue.');
    process.exit(1);
  }

  return { anomalies, meta: Array.isArray(brut) ? {} : brut };
}

// Rapports bruts de plusieurs kits, chacun nomme par son navigateur : un seul
// rapport, ou chaque anomalie garde le navigateur qui l'a relevee. Un rapport
// absent est passe, le pipeline n'ayant peut-etre pas lance ce kit. Une page
// en panne sous un navigateur est non analysee, avec le nom de ce navigateur.
// Chaque kit donne aussi son seuil et s'il l'atteint, d'apres son recapitulatif.
function lireSources(sources) {
  const presentes = sources.filter(({ nom, chemin }) => {
    if (fs.existsSync(chemin)) return true;
    console.error(`${nom} : rapport absent (${chemin}), ignore.`);
    return false;
  });
  if (presentes.length === 0) {
    console.error('Aucun rapport a fusionner.');
    process.exit(1);
  }
  const meta = { results: {}, reglesAppliquees: {}, echecs: {} };
  const anomalies = [];
  const seuils = [];
  presentes.forEach(({ nom, chemin }) => {
    const taux = tauxDuKit(chemin);
    if (taux) seuils.push({ nom, seuil: taux.seuil, atteint: taux.atteint });
    const lu = lireRapport(chemin);
    const page = (url) => sansApplication(url, lu.meta.base);
    lu.anomalies.forEach((a) => anomalies.push({ ...a, url: page(a.url), navigateurs: [nom] }));
    Object.keys(lu.meta.results || {}).forEach((url) => { meta.results[page(url)] = []; });
    Object.entries(lu.meta.reglesAppliquees || {}).forEach(([adresse, regles]) => {
      const url = page(adresse);
      meta.reglesAppliquees[url] = [...new Set([...(meta.reglesAppliquees[url] || []), ...regles])];
    });
    Object.entries(lu.meta.echecs || {}).forEach(([adresse, raison]) => {
      const url = page(adresse);
      const ici = `${nom} : ${String(raison).split('\n')[0]}`;
      meta.echecs[url] = meta.echecs[url] ? `${meta.echecs[url]} ; ${ici}` : ici;
    });
  });
  return { anomalies, meta, seuils, navigateurs: presentes.map(({ nom }) => nom) };
}

// Adresse d'une page sans le site que son kit a teste (base) : deux kits qui testent chacun
// leur copie d'un site, sous un nom different, donnent une seule page du rapport fusionne.
// Une page d'un autre site garde son adresse complete. Les origines sont comparees une fois
// normalisees : http://site:80 et http://site sont le meme site.
function sansApplication(url, base) {
  if (!base) return url;
  try {
    const page = new URL(url);
    return page.origin === new URL(base).origin ? page.pathname + page.search : url;
  } catch {
    return url;
  }
}

// Taux du recapitulatif (rgaa-summary.json) qu'un kit a ecrit a cote de son
// rapport brut ; null s'il manque, est illisible ou n'a pas de seuil.
function tauxDuKit(rapport) {
  try {
    const { taux } = JSON.parse(fs.readFileSync(path.join(path.dirname(rapport), 'rgaa-summary.json'), 'utf8'));
    return taux && Number.isInteger(taux.seuil) ? taux : null;
  } catch {
    return null;
  }
}

// Une ligne par seuil non atteint, avec les kits concernes :
// « Ne passe pas le seuil de 70 % sur Chromium et Firefox ».
function seuilsNonAtteints(seuils) {
  const parSeuil = new Map();
  seuils.filter((s) => !s.atteint).forEach(({ nom, seuil }) => parSeuil.set(seuil, [...(parSeuil.get(seuil) || []), nom]));
  return [...parSeuil].map(([seuil, noms]) =>
    `Ne passe pas le seuil de ${seuil} % sur ${noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : noms[0]}`);
}

/* ------------------------------------------------------------------ */
/* 7. Regroupement                                                     */
/* ------------------------------------------------------------------ */

// Un meme element signale pour le meme critere par plusieurs regles (axe et
// htmlcs, ou un outil et un test bonus) n'est compte qu'une fois. On le
// reconnait a son selecteur, ou a defaut a un extrait de code identique.
function fusionnerDoublons(anomalies) {
  // Les attributs data-kit-* sont poses par les tests bonus pendant le test.
  const extrait = (a) => String(a.context || '').replace(/ data-kit-[a-z-]+="[^"]*"/g, '')
    .replace(/\s+/g, ' ').replace(/> </g, '><').trim();
  // htmlcs coupe ses extraits : "<fieldset><input type="checkbo...</fieldset>".
  const memeExtrait = (x, y) => {
    if (!x || !y) return false;
    const coupeX = x.includes('...');
    const coupeY = y.includes('...');
    if (coupeX && coupeY) return x === y;
    if (coupeX || coupeY) {
      const [coupe, entier] = coupeX ? [x, y] : [y, x];
      const debut = coupe.split('...')[0];
      return debut.length >= 25 && entier.startsWith(debut);
    }
    const [court, long] = x.length <= y.length ? [x, y] : [y, x];
    return court === long || (court.length >= 80 && long.startsWith(court));
  };
  const gardees = [];
  const parPage = new Map();
  let fusions = 0;
  anomalies.forEach((a) => {
    const { critere } = resoudreCritere(a);
    if (!critere) { gardees.push(a); return; }
    const cle = a.url + ' ' + critere;
    const voisines = parPage.get(cle) || [];
    const autreRegle = (k) => k.code !== a.code && !(k.aussi || []).includes(a.code);
    // Rapport fusionne : le meme element releve sous un autre navigateur.
    const autreNavigateur = (k) => (a.navigateurs || []).some((n) => !k.navigateurs.includes(n));
    const nouveau = (k) => autreRegle(k) || autreNavigateur(k);
    const double = voisines.find((k) => nouveau(k) && a.selector && k.selector === a.selector)
      || voisines.find((k) => nouveau(k) && memeExtrait(extrait(k), extrait(a)));
    if (double) {
      if (autreRegle(double)) {
        double.aussi = [...(double.aussi || []), a.code];
        fusions += 1;
      }
      if (a.navigateurs) double.navigateurs = [...new Set([...double.navigateurs, ...a.navigateurs])];
      if ((a.type || 'error') === 'error') double.type = 'error';
      return;
    }
    const copie = { ...a };
    voisines.push(copie);
    parPage.set(cle, voisines);
    gardees.push(copie);
  });
  return { anomalies: gardees, fusions };
}

function regrouper(anomalies) {
  const parCritere = new Map();
  const nonClassees = [];

  anomalies.forEach((anomalie) => {
    const { critere, source } = resoudreCritere(anomalie);

    if (!critere) {
      nonClassees.push({ ...anomalie, source });
      return;
    }

    if (!parCritere.has(critere)) {
      parCritere.set(critere, {
        critere,
        thematique: Number(critere.split('.')[0]),
        libelle: LIBELLES_CRITERES[critere] || '(libelle non renseigne)',
        occurrences: []
      });
    }

    parCritere.get(critere).occurrences.push({
      url: anomalie.url,
      type: anomalie.type || 'error',
      message: anomalie.message,
      selecteur: anomalie.selector,
      contexte: anomalie.context,
      code: anomalie.code,
      aussi: anomalie.aussi,
      navigateurs: anomalie.navigateurs,
      runner: anomalie.runner
    });
  });

  // Regroupement par thematique
  const parThematique = new Map();
  parCritere.forEach((entree) => {
    const num = entree.thematique;
    if (!parThematique.has(num)) {
      parThematique.set(num, {
        numero: num,
        nom: THEMATIQUES[num] || 'Thematique inconnue',
        criteres: []
      });
    }
    parThematique.get(num).criteres.push(entree);
  });

  // Tri : thematiques par numero, criteres par numero
  const resultat = [...parThematique.values()].sort((a, b) => a.numero - b.numero);
  resultat.forEach((t) => {
    t.criteres.sort((a, b) => {
      const na = Number(a.critere.split('.')[1]);
      const nb = Number(b.critere.split('.')[1]);
      return na - nb;
    });
  });

  return { thematiques: resultat, nonClassees };
}

/* ------------------------------------------------------------------ */
/* 8. Taux RGAA, seuil et rapports (JUnit, HTML)                      */
/* ------------------------------------------------------------------ */

// Les pages analysees (hors pages non analysees) et leurs erreurs, une fois
// les resultats ecartes retires et les doublons fusionnes.
function bilanDesPages(meta, anomalies, echecs) {
  const enEchec = new Set(echecs.map((e) => e.url));
  const urls = Object.keys(meta.results || { '(page unique)': [] }).filter((u) => !enEchec.has(u));
  const erreurs = new Map(urls.map((u) => [u, []]));
  anomalies
    .filter((a) => (a.type || 'error') === 'error' && erreurs.has(a.url))
    .forEach((a) => erreurs.get(a.url).push(a));
  const sansErreur = urls.filter((u) => erreurs.get(u).length === 0).length;
  return { urls, erreurs, sansErreur };
}

// Taux de conformite selon la methode du RGAA, sur les criteres que le kit
// controle : criteres valides / criteres applicables. Un critere est
// applicable sur une page si axe y a applique une de ses regles (meta.reglesAppliquees)
// ou s'il y est en erreur ; il est valide s'il n'y a aucune erreur. Le taux
// global valide un critere s'il l'est sur toutes les pages ou il est
// applicable ; le taux moyen est la moyenne des taux des pages. Les resultats
// a verifier n'entrent pas dans le calcul. Un taux arrondi n'affiche 100 % que
// s'il est exact, et 0 % que s'il est nul : 99,6 % s'affiche 99 %.
// https://accessibilite.numerique.gouv.fr/obligations/evaluation-conformite/
const arrondir = (taux) => Math.min(Math.max(Math.round(taux), taux > 0 ? 1 : 0), taux < 100 ? 99 : 100);

function tauxRgaa(meta, bilan) {
  const regles = meta.reglesAppliquees || {};
  const pourcent = (valides, applicables) => (applicables ? (valides * 100) / applicables : 100);
  const applicables = new Set();
  const nonValides = new Set();
  const exacts = bilan.urls.map((url) => {
    const ici = new Set((regles[url] || []).map((r) => AXE_VERS_RGAA[r]).filter(Boolean));
    const enErreur = new Set(bilan.erreurs.get(url).map((a) => resoudreCritere(a).critere).filter(Boolean));
    enErreur.forEach((c) => ici.add(c));
    ici.forEach((c) => applicables.add(c));
    enErreur.forEach((c) => nonValides.add(c));
    return pourcent(ici.size - enErreur.size, ici.size);
  });
  const valides = applicables.size - nonValides.size;
  return {
    valides,
    applicables: applicables.size,
    global: arrondir(pourcent(valides, applicables.size)),
    moyen: arrondir(exacts.length ? exacts.reduce((a, b) => a + b, 0) / exacts.length : 100),
    parPage: new Map(bilan.urls.map((url, i) => [url, arrondir(exacts[i])]))
  };
}

// Seuil atteint : aucune erreur, ou un taux global d'au moins `seuil` %.
// Sans seuil, ou a 100, aucune erreur n'est admise, rattachee ou non a un critere.
function seuilAtteint(bilan, taux, seuil) {
  const erreurs = bilan.urls.length - bilan.sansErreur;
  if (erreurs === 0) return true;
  if (seuil === null || seuil === 100) return false;
  return taux.valides * 100 >= seuil * taux.applicables;
}

function texteDuSeuil(bilan, taux, seuil) {
  return `Taux global (criteres controles automatiquement) : ${taux.valides} critere(s) sur ${taux.applicables} ` +
    `valide(s) (${taux.global} %), seuil ${seuil} % : ${seuilAtteint(bilan, taux, seuil) ? 'atteint' : 'non atteint'}\n` +
    `Taux moyen de toutes les pages : ${taux.moyen} %`;
}

function xml(texte) {
  return String(texte ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Une ligne par page pour l'onglet Tests de GitLab : en echec si la page a des
// erreurs (critere et element de chacune), en erreur si elle n'a pas ete analysee.
function ecrireJunit(fichier, bilan, echecs) {
  const cas = bilan.urls.map((url) => {
    const erreurs = bilan.erreurs.get(url);
    if (erreurs.length === 0) return `    <testcase classname="accessibilite" name="${xml(url)}"/>`;
    const detail = erreurs.map((a) => {
      const { critere } = resoudreCritere(a);
      return `${critere ? `Critere ${critere}` : a.code} : ${a.selector || ''} - ${a.message || ''}`;
    }).join('\n');
    return `    <testcase classname="accessibilite" name="${xml(url)}">\n` +
      `      <failure message="${erreurs.length} erreur(s)">${xml(detail)}</failure>\n    </testcase>`;
  });
  echecs.forEach((e) => {
    cas.push(`    <testcase classname="accessibilite" name="${xml(e.url)}">\n` +
      `      <error message="${xml(e.raison)}"/>\n    </testcase>`);
  });
  const echouees = bilan.urls.length - bilan.sansErreur;
  fs.writeFileSync(fichier, '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n' +
    `  <testsuite name="Accessibilite RGAA 4.1" tests="${cas.length}" failures="${echouees}" errors="${echecs.length}">\n` +
    `${cas.join('\n')}\n  </testsuite>\n</testsuites>\n`, 'utf8');
}

// Rapport HTML autonome, une section par page : chaque anomalie avec son
// critere, son type, l'element et le message, tests bonus du kit compris.
// Ses textes sont accentues, a la difference du journal et du .txt.
// navigateurs : ceux du rapport fusionne, dont l'en-tete donne les noms.
// Le rapport est lui-meme accessible : zones et lien d'evitement, chaque page du
// tableau des pages menant a sa section, legendes distinctes, tableaux qui
// defilent dans une zone atteinte au clavier plutot que d'elargir la page.
function ecrireHtml(fichier, bilan, taux, anomalies, echecs, seuil, seuilsDesKits = [], navigateurs = []) {
  const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  const sous = navigateurs.length === 0 ? ''
    : `, sous ${navigateurs.length > 1 ? `${navigateurs.slice(0, -1).join(', ')} et ${navigateurs.at(-1)}` : navigateurs[0]}`;
  const perimetre = `Tests automatiques sur ${pluriel(bilan.urls.length, 'page')}${sous}.`;
  const verdict = seuil === null ? ''
    : ` Seuil du projet : ${seuil} %, ${seuilAtteint(bilan, taux, seuil) ? 'atteint' : 'non atteint'}.`;
  const tauxGlobal = `Critères validés : ${taux.valides} sur ${pluriel(taux.applicables, 'contrôlé')} automatiquement ` +
    `(${taux.global} %).${verdict}`;
  const avecNavigateurs = anomalies.some((a) => a.navigateurs);
  const ligne = (a) => {
    const { critere } = resoudreCritere(a);
    const libelle = critere ? `${critere} ${LIBELLES_CRITERES[critere] || ''}` : 'non rattachée';
    const erreur = libelleType(a.type) === 'erreur';
    return `<tr class="${erreur ? 'erreur' : 'a-verifier'}"><td>${xml(libelle)}</td><td>${erreur ? 'Erreur' : 'À vérifier'}</td>` +
      `<td><code>${xml(a.selector)}</code></td><td>${xml(a.message)}</td><td><code>${xml(a.code)}</code></td>` +
      `${avecNavigateurs ? `<td>${xml((a.navigateurs || []).join(', '))}</td>` : ''}</tr>`;
  };
  const rang = (a) => (libelleType(a.type) === 'erreur' ? 0 : 1);
  // Zone de defilement d'un tableau, nommee par sa legende.
  const defilant = (id, legende, tableau) => `<div class="defilement" role="region" aria-labelledby="${id}" tabindex="0">\n` +
    `<table><caption id="${id}">${xml(legende)}</caption>${tableau}</table>\n</div>`;
  const resume = bilan.urls.map((url, i) => {
    const toutes = anomalies.filter((a) => a.url === url);
    const erreurs = toutes.filter((a) => rang(a) === 0).length;
    return `<tr><th scope="row"><a href="#page-${i + 1}">${xml(url)}</a></th><td>${erreurs}</td><td>${toutes.length - erreurs}</td>` +
      `<td>${taux.parPage.get(url)} %</td></tr>`;
  });
  const sections = bilan.urls.map((url, i) => {
    const toutes = anomalies.filter((a) => a.url === url).sort((a, b) => rang(a) - rang(b));
    const contenu = toutes.length === 0
      ? '<p>Aucune anomalie.</p>'
      : defilant(`anomalies-${i + 1}`, `Anomalies de ${url}`, '<thead><tr><th scope="col">Critère RGAA</th>' +
        '<th scope="col">Type</th><th scope="col">Élément</th><th scope="col">Message</th><th scope="col">Code</th>' +
        `${avecNavigateurs ? '<th scope="col">Navigateur(s)</th>' : ''}</tr></thead>` +
        `<tbody>${toutes.map(ligne).join('\n')}</tbody>`) + '\n' +
        '<p class="masque">Aucune erreur : les résultats à vérifier de cette page sont masqués.</p>';
    return `<section aria-labelledby="page-${i + 1}">\n<h2 id="page-${i + 1}">${xml(url)}</h2>\n${contenu}\n</section>`;
  });
  const nonAnalysees = echecs.length === 0 ? '' : '<section aria-labelledby="non-analysees">\n' +
    '<h2 id="non-analysees">Pages non analysées</h2>\n<ul>' +
    echecs.map((e) => `<li>${xml(e.url)} : ${xml(e.raison)}</li>`).join('') + '</ul>\n</section>';
  const bilanGeneral = [perimetre, tauxGlobal, `Moyenne des pages : ${taux.moyen} %`, ...seuilsNonAtteints(seuilsDesKits)];
  fs.writeFileSync(fichier, `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rapport d'accessibilité RGAA 4.1</title>
<style>
body { font-family: system-ui, sans-serif; margin: 1rem auto; max-width: 70rem; padding: 0 1rem; color: #1e1e1e; background: #fff; line-height: 1.5; }
a { color: #000091; }
:focus-visible { outline: 3px solid #000091; outline-offset: 2px; }
.evitement { position: absolute; left: -999rem; }
.evitement:focus { position: static; }
/* Tableau plus large que l'ecran (320 px) : il defile dans sa zone, que le clavier atteint. */
.defilement { overflow-x: auto; margin: .5rem 0 1.5rem; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #929292; padding: .4rem; text-align: left; vertical-align: top; }
th[scope="row"], code { overflow-wrap: anywhere; }
caption { text-align: left; font-weight: bold; }
/* Rouge : erreur ; orange : à vérifier. La colonne Type le dit aussi en texte. */
tr.erreur { background: #fde8e8; box-shadow: inset .3rem 0 #b3261e; }
tr.a-verifier { background: #fff1db; box-shadow: inset .3rem 0 #a65300; }
body:has(#masquer-a-verifier:checked) tr.a-verifier { display: none; }
body:has(#masquer-a-verifier:checked) section:not(:has(tr.erreur)) .defilement { display: none; }
.masque { display: none; }
body:has(#masquer-a-verifier:checked) section:not(:has(tr.erreur)) .masque { display: block; }
</style>
</head>
<body>
<a class="evitement" href="#contenu">Aller au contenu</a>
<header>
<h1>Rapport d'accessibilité RGAA 4.1</h1>
</header>
<main id="contenu" tabindex="-1">
<ul>
${bilanGeneral.map((l) => `<li>${xml(l)}</li>`).join('\n')}
</ul>
${defilant('titre-pages', 'Pages analysées', '<thead><tr><th scope="col">Page</th><th scope="col">Erreurs</th><th scope="col">À vérifier</th><th scope="col">Taux de la page</th></tr></thead>\n' +
  `<tbody>${resume.join('\n')}</tbody>`)}
<p><input type="checkbox" id="masquer-a-verifier">
<label for="masquer-a-verifier">Masquer les résultats à vérifier</label></p>
${sections.join('\n')}
${nonAnalysees}
</main>
</body>
</html>
`, 'utf8');
}

/* ------------------------------------------------------------------ */
/* 9. Affichage console                                                */
/* ------------------------------------------------------------------ */

const SANS_COULEUR = { gras: '', rouge: '', jaune: '', vert: '', gris: '', fin: '' };
const COULEURS = process.stdout.isTTY && !process.env.NO_COLOR
  ? { gras: '\x1b[1m', rouge: '\x1b[31m', jaune: '\x1b[33m', vert: '\x1b[32m', gris: '\x1b[90m', fin: '\x1b[0m' }
  : SANS_COULEUR;

function libelleType(type) {
  return (type || 'error') === 'error' ? 'erreur' : 'a verifier';
}

function tronquer(texte, longueur) {
  if (!texte) return '';
  const propre = String(texte).replace(/\s+/g, ' ').trim();
  return propre.length > longueur ? `${propre.slice(0, longueur - 1)}…` : propre;
}

// ecrire : la console par defaut, ou les lignes d'un fichier (sans couleurs).
function afficher(groupes, anomalies, detaille, ecartees = [], fusions = 0, echecs = [], seuil = null,
  ecrire = console.log, c = COULEURS) {
  const totalErreurs = anomalies.filter((a) => (a.type || 'error') === 'error').length;
  const totalAutres = anomalies.length - totalErreurs;
  const urls = new Set(anomalies.map((a) => a.url));

  ecrire('');
  ecrire(`${c.gras}RECAPITULATIF PAR CRITERE RGAA 4.1${c.fin}`);
  ecrire('='.repeat(60));
  ecrire(`Anomalies : ${c.rouge}${totalErreurs} erreur(s)${c.fin}` +
    (totalAutres ? `, ${totalAutres} avertissement(s)/note(s)` : '') +
    ` sur ${urls.size} page(s)`);
  if (echecs.length > 0) ecrire(`${c.rouge}${echecs.length} page(s) non analysee(s) : voir la fin du recapitulatif${c.fin}`);
  if (seuil) ecrire(seuil);
  ecrire('');

  if (groupes.thematiques.length === 0) {
    ecrire(`${c.vert}Aucune anomalie rattachee a un critere RGAA.${c.fin}`);
  }

  groupes.thematiques.forEach((thematique) => {
    const total = thematique.criteres.reduce((n, cr) => n + cr.occurrences.length, 0);
    ecrire(`${c.gras}${thematique.numero}. ${thematique.nom}${c.fin} ${c.gris}(${total})${c.fin}`);

    thematique.criteres.forEach((critere) => {
      ecrire(`  ${c.rouge}Critere ${critere.critere}${c.fin} ` +
        `${c.gris}x${critere.occurrences.length}${c.fin}`);
      ecrire(`    ${critere.libelle}`);

      const aAfficher = detaille ? critere.occurrences : critere.occurrences.slice(0, 3);
      // La page de chaque element : avec plusieurs pages, le selecteur seul ne
      // dit pas ou chercher.
      aAfficher.forEach((o) => {
        const navigateurs = o.navigateurs ? ` [${o.navigateurs.join(', ')}]` : '';
        ecrire(`    ${c.gris}- ${tronquer(o.selecteur, 60)} (${o.url})${navigateurs}${c.fin}`);
        if (detaille) {
          ecrire(`      [${libelleType(o.type)}] ${o.message || ''}`);
          ecrire(`      ${c.gris}${tronquer(o.contexte, 70)}${c.fin}`);
        }
      });
      if (!detaille && critere.occurrences.length > 3) {
        ecrire(`    ${c.gris}  … et ${critere.occurrences.length - 3} autre(s)${c.fin}`);
      }
      ecrire('');
    });
  });

  if (groupes.nonClassees.length > 0) {
    ecrire(`${c.jaune}Non rattachees a un critere RGAA (${groupes.nonClassees.length})${c.fin}`);
    ecrire(`${c.gris}Completez les tables du script pour les classer.${c.fin}`);
    const codes = new Map();
    groupes.nonClassees.forEach((a) => {
      codes.set(a.code, (codes.get(a.code) || 0) + 1);
    });
    [...codes.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([code, n]) => ecrire(`  ${c.gris}- ${tronquer(code, 70)} (x${n})${c.fin}`));
    if (detaille) {
      groupes.nonClassees.forEach((a) => {
        ecrire(`  - ${a.code} : ${a.selector || ''} (${a.url})`);
        ecrire(`      [${libelleType(a.type)}] ${a.message || ''}`);
      });
    }
    ecrire('');
  }

  if (fusions > 0) {
    ecrire(`${c.gris}Doublons fusionnes (meme element signale par plusieurs regles) : ${fusions}${c.fin}`);
    ecrire('');
  }

  if (ecartees.length > 0) {
    const raisons = new Map();
    ecartees.forEach((a) => raisons.set(a.nonApplicable, (raisons.get(a.nonApplicable) || 0) + 1));
    ecrire(`${c.gris}Ecartees apres verification sur la page (non applicables) : ${ecartees.length}${c.fin}`);
    [...raisons.entries()].forEach(([raison, n]) => ecrire(`  ${c.gris}- ${raison} (x${n})${c.fin}`));
    ecrire('');
  }

  if (echecs.length > 0) {
    ecrire(`${c.rouge}Pages non analysees (${echecs.length}) : leurs resultats ne figurent pas ci-dessus${c.fin}`);
    echecs.forEach((e) => ecrire(`  - ${e.url}\n    ${c.gris}${e.raison}${c.fin}`));
    ecrire('');
  }

  ecrire('='.repeat(60));
  ecrire(`${c.jaune}Rappel : ce recapitulatif traduit des regles WCAG vers la${c.fin}`);
  ecrire(`${c.jaune}nomenclature RGAA. Il ne constitue pas un audit : les outils${c.fin}`);
  ecrire(`${c.jaune}automatiques ne couvrent qu'une partie des 106 criteres.${c.fin}`);
  ecrire('');
}

/* ------------------------------------------------------------------ */
/* 10. Point d'entree                                                  */
/* ------------------------------------------------------------------ */

function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const detaille = args.includes('--detail');

  // Options suivies d'une valeur.
  const valeur = (option) => {
    const i = args.indexOf(option);
    return i !== -1 ? args[i + 1] : null;
  };
  const sortieJson = valeur('--json');
  const sortieJunit = valeur('--junit');
  const sortieTxt = valeur('--txt');
  const sortieHtml = valeur('--html');
  const seuilTexte = valeur('--seuil');
  if (seuilTexte !== null && !/^(100|[1-9]?[0-9])$/.test(seuilTexte)) {
    console.error(`Seuil illisible : ${JSON.stringify(seuilTexte)}, pourcentage entier de 0 a 100 attendu.`);
    process.exit(1);
  }
  const seuil = seuilTexte === null ? null : Number(seuilTexte);

  const avecValeur = ['--json', '--junit', '--txt', '--html', '--seuil'].map((o) => args.indexOf(o)).filter((i) => i !== -1);
  const positionnels = args.filter((a, i) => !a.startsWith('--') && !avecValeur.includes(i - 1));
  const sources = positionnels.map((p) => p.match(/^([^=/\\]+)=(.+)$/))
    .filter(Boolean).map(([, nom, fichier]) => ({ nom, chemin: path.resolve(fichier) }));
  const chemin = sources.length > 0 ? sources.map((s) => s.chemin).join(', ')
    : path.resolve(positionnels[0] || './a11y-report.json');

  const { anomalies: toutes, meta, seuils: seuilsDesKits, navigateurs } = sources.length > 0 ? lireSources(sources) : lireRapport(chemin);
  const echecs = Object.entries(meta.echecs || {}).map(([url, raison]) => ({
    url, raison: String(raison).replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0].trim()
  }));
  // Resultats d'outils ecartes apres verification sur la page reelle.
  const ecartees = toutes.filter((a) => a.nonApplicable);
  const { anomalies, fusions } = fusionnerDoublons(toutes.filter((a) => !a.nonApplicable));
  const groupes = regrouper(anomalies);
  const bilan = bilanDesPages(meta, anomalies, echecs);

  const taux = tauxRgaa(meta, bilan);
  const texteSeuil = seuil === null ? null : texteDuSeuil(bilan, taux, seuil);
  afficher(groupes, anomalies, detaille, ecartees, fusions, echecs, texteSeuil);
  if (sortieJunit) ecrireJunit(sortieJunit, bilan, echecs);
  if (sortieHtml) ecrireHtml(sortieHtml, bilan, taux, anomalies, echecs, seuil, seuilsDesKits, navigateurs);
  if (sortieTxt) {
    const lignes = [];
    afficher(groupes, anomalies, true, ecartees, fusions, echecs, texteSeuil, (l = '') => lignes.push(l), SANS_COULEUR);
    fs.writeFileSync(sortieTxt, `${lignes.join('\n')}\n`, 'utf8');
  }

  if (sortieJson) {
    const contenu = {
      genereLe: new Date().toISOString(),
      source: chemin,
      totalAnomalies: anomalies.length,
      doublonsFusionnes: fusions,
      avertissement: 'Traduction WCAG vers RGAA. Ne constitue pas un audit RGAA.',
      thematiques: groupes.thematiques,
      nonClassees: groupes.nonClassees,
      pagesNonAnalysees: echecs,
      taux: {
        criteresValides: taux.valides,
        criteresApplicables: taux.applicables,
        global: taux.global,
        moyen: taux.moyen,
        seuil,
        atteint: seuilAtteint(bilan, taux, seuil)
      },
      nonApplicables: ecartees.map((a) => ({
        url: a.url, raison: a.nonApplicable, code: a.code, message: a.message, selecteur: a.selector
      }))
    };
    fs.writeFileSync(sortieJson, JSON.stringify(contenu, null, 2), 'utf8');
    console.log(`Recapitulatif ecrit dans ${sortieJson}`);
  }

  // --code : 2 s'il reste des erreurs une fois les resultats ecartes retires et
  // que le taux global RGAA n'atteint pas le seuil, 0 sinon.
  const erreurs = anomalies.filter((a) => (a.type || 'error') === 'error').length;
  if (args.includes('--code')) process.exit(erreurs > 0 && !seuilAtteint(bilan, taux, seuil) ? 2 : 0);
  process.exit(strict && erreurs > 0 ? 1 : 0);
}

main();
