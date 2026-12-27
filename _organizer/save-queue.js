// Saves the page's draft to the server, one request at a time. No DOM here;
// tested by save-queue.test.mjs.
//
//   send()      sends the page's current draft with its current rev
//   reload()    replaces the page's draft and rev with the server's
//   onError(e)  a save failed; it is tried again
//   onSaved()   a save worked
const RETRY_MS = 5000;

export function createSaver({ send, reload, onError, onSaved }) {
  let edits = 0;   // counts the edits on the page
  let saved = 0;   // the last edit that the server has, or that a reload replaced
  let run = null;  // the promise of the running save; true when all is saved
  let timer;

  const unsaved = () => saved < edits;

  async function work() {
    try {
      while (unsaved()) {
        const at = edits;
        try {
          await send();
          saved = Math.max(saved, at);
          onSaved();
        } catch (e) {
          if (e.status !== 409) throw e;
          // The server has a newer draft. The edits made until it is loaded are
          // replaced by it: sent with the new rev, they would overwrite it.
          await reload();
          reset();
        }
      }
      return true;
    } catch (e) {
      onError(e);
      timer = setTimeout(start, RETRY_MS);
      return false;
    } finally {
      run = null;
    }
  }

  function start() {
    clearTimeout(timer);
    if (!run && unsaved()) run = Promise.resolve().then(work);
    return run || Promise.resolve(true);
  }

  // The page's draft was replaced by the server's: nothing is unsaved.
  function reset() {
    saved = edits;
    clearTimeout(timer);
  }

  return {
    changed() { edits += 1; start(); },
    flush: start,
    reset,
    unsaved,
  };
}
