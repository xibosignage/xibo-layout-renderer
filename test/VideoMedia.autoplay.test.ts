/*
 * A video or audio widget whose unmuted play() the browser refuses (its autoplay
 * policy, before any user gesture). xibosignageltd/chromeos#367 and #269: the
 * renderer reported a layout fault and skipped the media, and on ChromeOS any
 * fault carrying a layoutId makes the whole layout invalid for a day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const posted: any[] = [];

vi.mock('../src/Lib/pwa-sw', () => ({
    default: () => ({
        getSW: async () => ({}),
        postMsg: async (msg: any) => { posted.push(msg); return true; },
    }),
}));

/** A video.js player whose play() is refused while unmuted, as Chrome does */
class AutoplayPlayer {
    isMuted = true;
    playing = false;
    disposed = false;
    playAttempts: boolean[] = [];
    readyCallbacks: (() => void)[] = [];

    on() {}
    off() {}
    ready(cb: () => void) { this.readyCallbacks.push(cb); }
    loop() { return false; }
    error() { return null; }
    currentTime() { return 0; }
    duration() { return 20; }
    muted(value?: boolean) {
        if (value !== undefined) this.isMuted = value;
        return this.isMuted;
    }
    play() {
        this.playAttempts.push(this.isMuted);
        if (!this.isMuted) {
            return Promise.reject(new DOMException('play() failed because the user didn\'t interact', 'NotAllowedError'));
        }
        this.playing = true;
        return Promise.resolve();
    }
    isDisposed() { return this.disposed; }
    dispose() { this.disposed = true; }
    el() { return null; }
}

let player: AutoplayPlayer;

vi.mock('video.js', () => {
    const videojs: any = () => player;
    videojs.getPlayer = () => player;
    return { default: videojs };
});

import { VideoMedia } from '../src/Modules/Media/VideoMedia';
import { AudioMedia } from '../src/Modules/Media/AudioMedia';
import * as Generators from '../src/Modules/Generators';
const resetSoundBlockedReport = () => (Generators as any).resetSoundBlockedReport?.();

function makeMedia(id: number, opts: { muted: boolean; type?: string; html?: HTMLElement }) {
    const media: any = {
        id: String(id),
        mediaId: String(id),
        containerName: `M-${id}`,
        mediaType: opts.type ?? 'video',
        uri: `${id}.webm`,
        url: `/library/${id}.webm`,
        duration: 20,
        muted: opts.muted,
        loop: false,
        html: opts.html,
        emitter: { emit: vi.fn() },
        region: {
            id: 'R-1',
            regionId: '1',
            totalMediaObjects: 2,
            prepareNextMedia: vi.fn(),
            isFrozenOn: () => false,
            willTransitionOut: () => false,
            layout: { id: 135 },
            xlr: { config: { platform: 'chromeOS' } },
        },
    };
    return media;
}

const xlr: any = { config: { platform: 'chromeOS' } };

function startVideo(id: number, muted: boolean) {
    const media = makeMedia(id, { muted });
    const $video = document.createElement('video');
    $video.className = `media--item V-${id}-vid`;
    document.body.appendChild($video);

    // getMediaId() names the element after the media
    media.containerName = `V-${id}`;
    const vp = VideoMedia(media, xlr);
    vp.init();
    player.readyCallbacks.forEach((cb) => cb());
    return { media, vp };
}

const flush = async () => {
    await vi.advanceTimersByTimeAsync(200);
    for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('VideoMedia: browser refuses unmuted autoplay', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        posted.length = 0;
        player = new AutoplayPlayer();
        resetSoundBlockedReport();
        document.body.innerHTML = '';
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('plays the video muted instead of skipping it', async () => {
        const { media } = startVideo(12, false);
        await flush();

        expect(player.playAttempts).toEqual([false, true]);
        expect(player.playing).toBe(true);
        expect(player.disposed).toBe(false);
        expect(media.emitter.emit).not.toHaveBeenCalledWith('end', media);
    });

    it('never reports a fault that would invalidate the layout', async () => {
        startVideo(12, false);
        await flush();

        expect(posted.filter((f) => f.layoutId)).toEqual([]);
        expect(posted.some((f) => f.code === 2099)).toBe(false);
    });

    it('raises one display warning that sound was blocked, not one per play', async () => {
        startVideo(12, false);
        await flush();
        player = new AutoplayPlayer();
        startVideo(13, false);
        await flush();

        expect(posted).toHaveLength(1);
        expect(posted[0]).toMatchObject({ type: 'MEDIA_FAULT', layoutId: 0 });
        expect(posted[0].reason).toMatch(/sound/i);
    });

    it('does not warn when the widget is muted anyway', async () => {
        startVideo(12, true);
        await flush();

        expect(player.playAttempts).toEqual([true]);
        expect(player.playing).toBe(true);
        expect(posted).toEqual([]);
    });
});

describe('AudioMedia: browser refuses unmuted autoplay', () => {
    beforeEach(() => {
        posted.length = 0;
        resetSoundBlockedReport();
        document.body.innerHTML = '';
    });

    it('keeps playing muted, warns once and shows no play button', async () => {
        const $audio = document.createElement('audio');
        const attempts: boolean[] = [];
        $audio.play = function (this: HTMLAudioElement) {
            attempts.push(this.muted);
            return this.muted
                ? Promise.resolve()
                : Promise.reject(new DOMException('refused', 'NotAllowedError'));
        };
        const $wrap = document.createElement('div');
        $wrap.appendChild($audio);
        document.body.appendChild($wrap);

        const media = makeMedia(14, { muted: false, type: 'audio', html: $audio });
        AudioMedia(media).init();
        for (let i = 0; i < 10; i++) await Promise.resolve();

        expect(attempts).toEqual([false, true]);
        expect(document.querySelector('.play-audio-btn')).toBeNull();
        expect(posted).toHaveLength(1);
        expect(posted[0].layoutId).toBe(0);
    });
});
