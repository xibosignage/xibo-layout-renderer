/*
 * A zone that shows a single image/video once its widget duration ends.
 * xibosignage/electron-player#274: a single looping video went blank.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('video.js', () => import('./fakeVideojs'));

import Region from '../src/Modules/Region/Region';
import { IMedia } from '../src/Types/Media';
import { created, resetFakeVideojs } from './fakeVideojs';

type WidgetXml = { id: string; type: 'video' | 'image'; duration: number; loop?: boolean };

function regionXml(widgets: WidgetXml[]) {
    const media = widgets.map((w) => `
        <media id="${w.id}" type="${w.type}" render="native" duration="${w.duration}" fileId="${w.id}">
            <options>
                <uri>${w.id}.${w.type === 'video' ? 'mp4' : 'png'}</uri>
                <loop>${w.loop ? 1 : 0}</loop>
            </options>
        </media>`).join('');

    const xml = `<region id="1654" width="960" height="540" top="0" left="0" zindex="1">
        <options><loop>0</loop></options>${media}
    </region>`;

    return new DOMParser().parseFromString(xml, 'text/xml').documentElement;
}

/**
 * Play one region of a layout whose other regions are still running, so the
 * layout doesn't end when this region completes.
 */
function playRegion(widgets: WidgetXml[]) {
    const $layout = document.createElement('div');
    $layout.id = 'L-1';
    $layout.dataset.sequence = '0';
    document.body.appendChild($layout);

    const xlr: any = {
        config: { platform: 'electron', appHost: 'http://localhost/', config: {} },
        emitter: { emit: vi.fn() },
        playlistCycleGroupSequence: new Map(),
        playlistCycleGroupPlays: new Map(),
    };

    const layout: any = {
        id: 1,
        layoutId: 1,
        containerName: 'L-1',
        index: 0,
        scaleFactor: 1,
        sWidth: 1920,
        sHeight: 1080,
        bgImage: '',
        html: $layout,
        isOverlay: false,
        allEnded: false,
        regions: [],
        actionController: undefined,
        drawer: null,
        // Other regions are still playing
        regionExpired: vi.fn(),
    };

    const region = new Region(layout, regionXml(widgets), '1654', { idCounter: 0 } as any, xlr);
    region.index = 0;
    layout.regions.push(region);
    region.run();

    return { region, xlr };
}

const livePlayers = () => created.filter((p) => !p.disposed);
const widgetStarts = (xlr: any) => xlr.emitter.emit.mock.calls.filter((c: any[]) => c[0] === 'widgetStart').length;
const isShown = (el: Element | null | undefined) =>
    el instanceof HTMLElement && el.isConnected && el.style.visibility === 'visible';

/** What Layout.disposeVideos() does when the layout ends */
function endLayout(region: Region) {
    region.mediaObjects.forEach((media: IMedia) => media.videoHandler?.stop(true));
}

describe('Region with a single image/video after its widget duration ends', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
        resetFakeVideojs();
        document.body.innerHTML = '';
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('keeps a single looping video playing until the layout ends', async () => {
        const { region, xlr } = playRegion([{ id: '2419', type: 'video', duration: 73, loop: true }]);

        expect(livePlayers()).toHaveLength(1);
        const player = livePlayers()[0];
        expect(player.looping).toBe(true);

        // The widget duration ends; the layout's longer videos are still playing
        await vi.advanceTimersByTimeAsync(73_000 + 100);
        expect(region.complete).toBe(true);

        // The same player is still on screen and looping, not replayed or disposed
        expect(player.disposed).toBe(false);
        expect(isShown(player.el())).toBe(true);
        expect(region.html.contains(player.el())).toBe(true);
        expect(livePlayers()).toEqual([player]);
        expect(widgetStarts(xlr)).toBe(1);

        // Still there well after its duration
        await vi.advanceTimersByTimeAsync(80_000);
        expect(player.disposed).toBe(false);
        expect(isShown(player.el())).toBe(true);

        // The layout ending disposes it
        endLayout(region);
        expect(player.disposed).toBe(true);
        expect(livePlayers()).toHaveLength(0);
    });

    it('holds a single non-looping video on its last frame until the layout ends', async () => {
        const { region, xlr } = playRegion([{ id: '2419', type: 'video', duration: 73 }]);
        const player = livePlayers()[0];
        expect(player.looping).toBe(false);

        await vi.advanceTimersByTimeAsync(73_000 + 100);

        expect(player.disposed).toBe(false);
        expect(isShown(player.el())).toBe(true);
        expect(livePlayers()).toEqual([player]);
        expect(widgetStarts(xlr)).toBe(1);

        endLayout(region);
        expect(player.disposed).toBe(true);
    });

    it.each([true, false])('keeps a single image (loop: %s) on screen', async (loop) => {
        const { region } = playRegion([{ id: '3000', type: 'image', duration: 10, loop }]);
        const $image = region.html.querySelector('.media--item');
        expect(isShown($image)).toBe(true);

        await vi.advanceTimersByTimeAsync(10_000 + 100);
        expect(region.complete).toBe(true);
        expect(isShown($image)).toBe(true);

        await vi.advanceTimersByTimeAsync(30_000);
        expect(isShown($image)).toBe(true);
    });

    it('still plays through a region where a looping video is one of several widgets', async () => {
        const { region, xlr } = playRegion([
            { id: '2419', type: 'video', duration: 10, loop: true },
            { id: '3000', type: 'image', duration: 10 },
        ]);
        const firstPlayer = livePlayers()[0];

        // The video's turn ends: it is disposed and the image shows
        await vi.advanceTimersByTimeAsync(10_000 + 100);
        const $image = region.html.querySelector('[data-media-id="3000"]');
        expect(firstPlayer.disposed).toBe(true);
        expect(isShown($image)).toBe(true);
        expect(region.complete).toBe(false);

        // The image's turn ends: the region completes and the video plays again
        await vi.advanceTimersByTimeAsync(10_000 + 100);
        expect(region.complete).toBe(true);
        expect(livePlayers()).toHaveLength(1);
        const secondPlayer = livePlayers()[0];
        expect(secondPlayer).not.toBe(firstPlayer);
        expect(isShown(secondPlayer.el())).toBe(true);
        expect(widgetStarts(xlr)).toBe(3);
    });
});
