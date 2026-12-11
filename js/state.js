// Data shared between modules.
//
// An imported variable can't be reassigned (`currentEpisode = ep` would throw),
// so shared values live on this object and modules change its properties:
//   state.currentEpisode = ep;

export const state = {
    episodes: [],          // newest first, from episodes.json
    currentEpisode: null,  // the one loaded in the player
};

// episodes.js fires this on `document` whenever a different episode is shown.
// Other modules listen instead of importing each other:
//   document.addEventListener(EPISODE_CHANGE, (e) => console.log(e.detail.title));
export const EPISODE_CHANGE = "audaily:episodechange";
