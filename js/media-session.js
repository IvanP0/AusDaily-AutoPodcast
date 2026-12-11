// Lock-screen and headphone controls (Media Session API).
//
// Puts the episode title and the AU logo on the phone's lock screen and in
// Control Centre / the notification shade, and makes the play/pause and skip
// buttons there (and on headphones) control the player.
// Browsers without the API simply skip all of this.

import { dom } from "./dom.js";
import { EPISODE_CHANGE } from "./state.js";
import { themeFor } from "./themes.js";
import { play, seekTo, skipBy } from "./player.js";

const { audio } = dom;
const session = navigator.mediaSession;

if (session) {
    const artwork = [
        { src: new URL("artwork-512.png", location.href).href, sizes: "512x512", type: "image/png" },
        { src: new URL("apple-touch-icon.png", location.href).href, sizes: "180x180", type: "image/png" },
    ];

    let current = null;

    // Title and artwork for the current episode
    function applyMetadata() {
        if (!current) return;
        session.metadata = new MediaMetadata({
            title: current.title,
            artist: "AU Daily",
            album: themeFor(current) ?? "AU Daily",
            artwork,
        });
    }

    document.addEventListener(EPISODE_CHANGE, ({ detail: ep }) => {
        current = ep;
        applyMetadata();
    });

    // iPhone Safari drops metadata that was set before the audio loaded or
    // started, so set it again whenever playback actually begins.
    audio.addEventListener("loadedmetadata", applyMetadata);
    audio.addEventListener("play", applyMetadata);

    // Buttons on the lock screen / headphones. Each one is optional, so a
    // browser that doesn't know an action throws and we just skip it.
    const handlers = {
        play: () => play(),
        pause: () => audio.pause(),
        seekbackward: (d) => skipBy(-(d.seekOffset || 15)),
        seekforward: (d) => skipBy(d.seekOffset || 30),
        seekto: (d) => seekTo(d.seekTime),
    };
    for (const [action, handler] of Object.entries(handlers)) {
        try { session.setActionHandler(action, handler); } catch {}
    }

    // Keep the lock-screen play/pause icon in sync
    audio.addEventListener("play", () => { session.playbackState = "playing"; });
    audio.addEventListener("pause", () => { session.playbackState = "paused"; });
    audio.addEventListener("emptied", () => { session.playbackState = "paused"; });

    // Lets the lock screen show a progress bar and where we are in it
    function updatePosition() {
        if (!Number.isFinite(audio.duration) || !session.setPositionState) return;
        try {
            session.setPositionState({
                duration: audio.duration,
                playbackRate: audio.playbackRate,
                position: Math.min(audio.currentTime, audio.duration),
            });
        } catch {}
    }
    for (const event of ["loadedmetadata", "play", "pause", "seeked", "ratechange"]) {
        audio.addEventListener(event, updatePosition);
    }
}
