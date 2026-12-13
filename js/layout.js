// Three columns on wide screens (1600px and up):
//   left    past episodes
//   middle  the episode card, with the script below it as its own card
//   right   chapters, this week's schedule and the podcast app card
// Below 1600px everything goes back where the HTML has it.
//
// Elements are moved, not copied, so their event listeners and state come along.

const wide = matchMedia("(min-width: 1600px)");
const scriptSlot = document.getElementById("script-slot");
const panel = document.getElementById("panel");
const transcript = document.getElementById("transcript");

// [element, where it goes on wide screens]
const moves = [
    [document.getElementById("chapters"), panel],
    [document.querySelector(".week"), panel],
    [document.querySelector(".subscribe"), panel],
    [transcript, scriptSlot],
];

// A marker left in each element's original spot, to put it back later
const homes = new Map(moves.map(([el]) => {
    const marker = document.createComment("layout home");
    el.before(marker);
    return [el, marker];
}));

let openedForWide = false;

function apply() {
    document.body.classList.toggle("is-wide", wide.matches);
    for (const [el, target] of moves) {
        if (wide.matches) target.append(el);
        else homes.get(el).after(el);
    }
    // With room for it, show the script straight away (once; the reader can close it)
    if (wide.matches && !openedForWide) {
        transcript.open = true;
        openedForWide = true;
    }
    document.dispatchEvent(new CustomEvent("audaily:layout", { detail: { wide: wide.matches } }));
}

wide.addEventListener("change", apply);
apply();
