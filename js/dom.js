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

    // Episode card
    latest: byId("latest"),
    latestEyebrow: byId("latest-eyebrow"),
    eyebrowText: byId("eyebrow-text"),
    latestTitle: byId("latest-title"),
    latestDate: byId("latest-date"),
    latestDuration: byId("latest-duration"),
    latestBadges: byId("latest-badges"),
    latestHeadlines: byId("latest-headlines"),
    shareBtn: byId("share-btn"),
    shareStatus: byId("share-status"),

    // Archive list
    episodeList: byId("episode-list"),
    episodeTemplate: byId("episode-template"),
    episodeCount: byId("episode-count"),

    // Weekly schedule card
    weekList: byId("week-list"),
    weekNote: byId("week-note"),

    // Transcript
    transcript: byId("transcript"),
    transcriptBody: byId("transcript-body"),
    followToggle: byId("follow-toggle"),

    // Mini player
    miniPlayer: byId("mini-player"),
    miniPlay: byId("mini-play"),
    miniInfo: byId("mini-info"),
    miniTitle: byId("mini-title"),
    miniTime: byId("mini-time"),
    miniProgressFill: byId("mini-progress-fill"),
};
