// Back to Trinket, for a reader the shelf sent here, is one step back: the
// shelf is the page before this one. Following the link as written would
// leave this page behind it, and on a phone Back from the shelf would then
// come here again before it left the app.
//
// Anyone else (an address typed in, a link from a store listing, a new tab)
// has no shelf behind them, and for them the link goes to the shelf as written.
//
// A file of its own and not a script in the page: the desktop window runs
// only scripts that come from the app.
const home = new URL('./', window.location.href).href;
const from = document.referrer.split(/[?#]/)[0];
const fromTheShelf = from === home || from === `${home}index.html`;

if (fromTheShelf && window.history.length > 1) {
  document.querySelector('a.back')?.addEventListener('click', (event) => {
    event.preventDefault();
    window.history.back();
  });
}
