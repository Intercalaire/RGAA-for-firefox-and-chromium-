'use strict';

// Theme de couleurs des pages testees, lu dans A11Y_THEME (clair ou sombre) :
// la preference prefers-color-scheme que le navigateur annonce aux pages,
// celle du systeme de l'utilisateur.

const THEMES = { clair: 'light', sombre: 'dark' };

// 'light' ou 'dark' ; un theme inconnu est une erreur.
function schemaCouleurs(theme = process.env.A11Y_THEME || 'clair') {
  if (!Object.prototype.hasOwnProperty.call(THEMES, theme)) {
    throw new Error(`A11Y_THEME inconnu : "${theme}" (clair ou sombre)`);
  }
  return THEMES[theme];
}

// Argument de lancement de Chromium pour pa11y, qui ne sait pas emuler les
// media : PreferredColorScheme de Blink, 0 sombre et 1 clair.
function argumentChromium(theme) {
  return `--blink-settings=preferredColorScheme=${schemaCouleurs(theme) === 'dark' ? 0 : 1}`;
}

module.exports = { THEMES, schemaCouleurs, argumentChromium };
