/*
 * An Audio widget on a display where the browser blocks autoplay. Chrome exempts
 * only <video> from the block when muted: a muted <audio>.play() is refused too
 * (NotAllowedError). The widget must still raise the "sound blocked" fault and
 * end, so its region moves on, and the fault must come back once it expires.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const posted: any[] = [];

vi.mock('../src/Lib/pwa-sw', () => ({
    default: () => ({
        getSW: async () => ({}),
        postMsg: async (msg: any) => { posted.push(msg); return true; },
    }),
}));

import { Media } from '../src/Modules/Media/Media';
import { resetSoundBlockedReport } from '../src/Modules/Generators';
import { FaultCodes } from '../src/Modules/Generators/Generators';

/** Chrome: audio play() is refused with or without sound before a user gesture */
function blockAudio($audio: HTMLAudioElement, opts: { duration?: number } = {}) {
    const attempts: boolean[] = [];
    $audio.play = function (this: HTMLAudioElement) {
        attempts.push(this.muted);
        return Promise.reject(new DOMException('play() failed because the user didn\'t interact', 'NotAllowedError'));
    };
    Object.defineProperty($audio, 'duration', {
        configurable: true,
        get: () => opts.duration ?? NaN,
    });
    return attempts;
}

function makeAudioMedia(duration: number) {
    const xml = new DOMParser().parseFromString(
        `<media id="14" type="audio" render="native" duration="${duration}" fileId="7"><options><uri>14.mp3</uri></options></media>`,
        'text/xml',
    ).documentElement;

    const region: any = {
        id: 'R-1',
        regionId: '1',
        html: document.createElement('div'),
        sWidth: 100,
        sHeight: 100,
        options: {},
        totalMediaObjects: 1,
        prepareNextMedia: vi.fn(),
        playNextMedia: vi.fn(),
        isFrozenOn: () => false,
        willTransitionOut: () => false,
        layout: { id: 135, layoutId: 135, sWidth: 100, sHeight: 100, scaleFactor: 1, isOverlay: false },
    };
    const xlr: any = {
        config: { platform: 'chromeOS', config: {}, appHost: '/' },
        emitter: { emit: vi.fn() },
    };

    region.xlr = xlr;
    const media: any = new Media(region, '14', xml, {}, xlr);
    region.currMedia = media;
    return { media, region };
}

const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe('AudioMedia: browser refuses audio even muted', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        posted.length = 0;
        resetSoundBlockedReport();
        document.body.innerHTML = '';
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('tries muted, then raises the sound-blocked fault on the display', async () => {
        const { media } = makeAudioMedia(0);
        const attempts = blockAudio(media.html, { duration: 30 });

        media.emitter.emit('start', media);
        await flush();

        expect(attempts).toEqual([false, true]);
        expect(posted).toHaveLength(1);
        expect(posted[0]).toMatchObject({
            type: 'MEDIA_FAULT',
            code: FaultCodes.FaultSoundBlocked,
            layoutId: 0,
        });
        expect(document.querySelector('.play-audio-btn')).toBeNull();
    });

    it('leaves the element unmuted, so it plays with sound once the browser allows it', async () => {
        const { media } = makeAudioMedia(0);
        blockAudio(media.html, { duration: 30 });

        media.emitter.emit('start', media);
        await flush();

        expect(media.html.muted).toBe(false);
    });

    it('at natural length, ends after the audio file\'s duration', async () => {
        const { media, region } = makeAudioMedia(0);
        blockAudio(media.html, { duration: 30 });

        media.emitter.emit('start', media);
        await flush();

        await vi.advanceTimersByTimeAsync(29_000);
        expect(region.playNextMedia).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1_500);
        expect(region.playNextMedia).toHaveBeenCalledTimes(1);
    });

    it('at natural length with an unknown file duration, ends after the fallback', async () => {
        const { media, region } = makeAudioMedia(0);
        blockAudio(media.html);

        media.emitter.emit('start', media);
        await flush();

        await vi.advanceTimersByTimeAsync(9_000);
        expect(region.playNextMedia).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1_500);
        expect(region.playNextMedia).toHaveBeenCalledTimes(1);
    });

    it('with a set duration, ends after that duration', async () => {
        const { media, region } = makeAudioMedia(15);
        blockAudio(media.html, { duration: 30 });

        media.emitter.emit('start', media);
        await flush();

        await vi.advanceTimersByTimeAsync(14_000);
        expect(region.playNextMedia).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1_500);
        expect(region.playNextMedia).toHaveBeenCalledTimes(1);
    });

    it('a widget that already ended is not ended again by the blocked play', async () => {
        const { media, region } = makeAudioMedia(0);
        blockAudio(media.html, { duration: 30 });

        media.emitter.emit('start', media);
        media.emitter.emit('end', media);
        await flush();
        await vi.advanceTimersByTimeAsync(60_000);

        expect(region.playNextMedia).toHaveBeenCalledTimes(1);
    });
});

describe('Sound-blocked fault expiry', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
        posted.length = 0;
        resetSoundBlockedReport();
        document.body.innerHTML = '';
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    async function playBlocked() {
        const { media } = makeAudioMedia(0);
        blockAudio(media.html, { duration: 30 });
        media.emitter.emit('start', media);
        await flush();
    }

    it('reports at most once before the fault expires', async () => {
        await playBlocked();
        vi.setSystemTime(new Date(2026, 11, 9, 23, 0, 0));
        await playBlocked();

        expect(posted).toHaveLength(1);
    });

    it('reports again once the previous fault has expired', async () => {
        await playBlocked();
        const expires = new Date(posted[0].expires.replace(' ', 'T'));

        vi.setSystemTime(new Date(expires.getTime() + 60_000));
        await playBlocked();
        await playBlocked();

        expect(posted).toHaveLength(2);
        expect(new Date(posted[1].expires.replace(' ', 'T')).getTime()).toBeGreaterThan(expires.getTime());
    });
});
