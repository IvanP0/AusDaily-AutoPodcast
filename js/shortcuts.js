// Keyboard shortcuts (desktop).
//
//   Space or K   play / pause
//   ← or J       back 15 s
//   → or L       forward 30 s
//   1 2 3 4      speed 1×, 1.25×, 1.5×, 2×
//
// Ignored while typing in a field or using the seek bar (which has its own
// arrow keys), and Space is left alone on buttons so it still presses them.

import { dom } from "./dom.js";
import { togglePlay, skipBy, setSpeed } from "./player.js";

const speedButtons = dom.speedGroup.querySelectorAll(".speed-btn");

document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;

    const target = event.target;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const onButton = target.closest("button, summary, a");

    switch (event.key) {
        case " ":
            if (onButton) return;          // let Space press the focused button
            event.preventDefault();         // stop the page scrolling
            togglePlay();
            break;
        case "k":
            togglePlay();
            break;
        case "ArrowLeft":
        case "j":
            event.preventDefault();
            skipBy(-15);
            break;
        case "ArrowRight":
        case "l":
            event.preventDefault();
            skipBy(30);
            break;
        case "1": case "2": case "3": case "4": {
            const btn = speedButtons[Number(event.key) - 1];
            if (btn) setSpeed(btn);
            break;
        }
    }
});
