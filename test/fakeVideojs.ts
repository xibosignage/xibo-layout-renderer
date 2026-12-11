/*
 * A small stand-in for video.js: jsdom can't play video, so tests use this to
 * see which players exist, which are disposed and whether they loop.
 */

export class FakePlayer {
    id: string;
    disposed = false;
    looping = false;
    playCount = 0;
    el_: HTMLElement | null;

    constructor(id: string, opts?: { loop?: boolean }) {
        this.id = id;
        this.looping = Boolean(opts?.loop);
        this.el_ = document.getElementById(id);
    }

    el() { return this.el_ as HTMLElement; }
    on() {}
    off() {}
    ready() {}
    error() { return null; }
    muted() {}
    currentTime() { return 0; }
    duration() { return 0; }
    loop(value?: boolean) {
        if (value !== undefined) this.looping = value;
        return this.looping;
    }
    play() { this.playCount++; return Promise.resolve(); }
    isDisposed() { return this.disposed; }
    get isDisposed_() { return this.disposed; }
    dispose() {
        this.disposed = true;
        this.el_?.remove();
        this.el_ = null;
        players.delete(this.id);
    }
}

export const players = new Map<string, FakePlayer>();
export const created: FakePlayer[] = [];

function videojs(id: string, opts?: { loop?: boolean }) {
    let player = players.get(id);
    if (!player) {
        player = new FakePlayer(id, opts);
        players.set(id, player);
        created.push(player);
    }
    return player;
}

videojs.getPlayer = (id: string) => players.get(id);

export function resetFakeVideojs() {
    players.clear();
    created.length = 0;
}

export default videojs;
