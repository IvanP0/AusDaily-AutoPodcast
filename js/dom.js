// Every element the app touches, looked up once.
// The HTML already has these, with ids.

const byId = (id) => document.getElementById(id);

export const dom = {
    // Player
    audio: byId("audio"),
    player: byId("player"),
    playBtn: byId("play-btn"),
    timeCurrent: byId("time-current"),
    timeTotal: byId("time-total"),
    seek: byId("seek"),
    skipBack: byId("skip-back"),
    skipFwd: byId("skip-fwd"),
    speedGroup: document.querySelector(".speed"),

    // Page states
    emptyState: byId("empty-state"),
    errorState: byId("error-state"),

    // Latest episode card
    latest: byId("latest"),
    latestTitle: byId("latest-title"),
    latestDate: byId("latest-date"),
    latestDuration: byId("latest-duration"),
    latestHeadlines: byId("latest-headlines"),

    // Archive list
    episodeList: byId("episode-list"),
    episodeTemplate: byId("episode-template"),
    episodeCount: byId("episode-count"),

    // Transcript
    transcript: byId("transcript"),
    transcriptBody: byId("transcript-body"),
};
