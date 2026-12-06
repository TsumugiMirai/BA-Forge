// The ring around what the keyboard is on (app.css) only while moving with
// Tab: browsers also show it on something clicked before once any key is
// pressed (Esc, Ctrl+S…), as a second frame around what is chosen.

export function ringsOnlyWhileTabbing() {
  const root = document.documentElement.classList
  window.addEventListener('keydown', (e) => e.key === 'Tab' && root.add('tabbing'), true)
  window.addEventListener('pointerdown', () => root.remove('tabbing'), true)
}
