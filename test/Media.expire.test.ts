/*
 * A widget that ends itself early with xiboIC.expireNow.
 * xibosignageltd/chromeos#366: the next widget in the region was never shown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Region from '../src/Modules/Region/Region';

type WidgetXml = { id: string; type: string; duration: number };

function regionXml(widgets: WidgetXml[]) {
    const media = widgets.map((w) => `
        <media id="${w.id}" type="${w.type}" render="html" duration="${w.duration}">
            <options></options>
        </media>`).join('');

    const xml = `<region id="1654" width="1920" height="1080" top="0" left="0" zindex="1">
        <options><loop>0</loop></options>${media}
    </region>`;

    return new DOMParser().parseFromString(xml, 'text/xml').documentElement;
}

/** Play one region of a layout whose other regions are still running. */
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
        loadIframe: vi.fn(),
        regionExpired: vi.fn(),
    };

    const region = new Region(layout, regionXml(widgets), '1654', { idCounter: 0 } as any, xlr);
    region.index = 0;
    layout.regions.push(region);
    region.run();

    return { region, xlr };
}

const $widget = (region: Region, id: string) =>
    region.html.querySelector(`[data-media-id="${id}"]`) as HTMLElement | null;

/** On screen, with the widget's iframe in it */
const isShownWithContent = (el: HTMLElement | null) =>
    el !== null && el.isConnected && el.style.visibility === 'visible' && el.querySelector('iframe') !== null;

describe('A widget that expires itself', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
        document.body.innerHTML = '';
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('shows the next widget when it expires before the next one is preloaded', async () => {
        // The layout from #366: a 30 s Embedded widget that expires itself after 4 s,
        // then an 8 s Text widget.
        const { region, xlr } = playRegion([
            { id: '1', type: 'embedded', duration: 30 },
            { id: '2', type: 'text', duration: 8 },
        ]);
        const embedded = region.mediaObjects[0];
        expect(region.currMedia).toBe(embedded);
        expect(isShownWithContent($widget(region, '1'))).toBe(true);

        await vi.advanceTimersByTimeAsync(4_000);
        embedded.expire();
        await vi.advanceTimersByTimeAsync(100);

        // The text widget plays, with its content
        expect(region.currMedia).toBe(region.mediaObjects[1]);
        expect(isShownWithContent($widget(region, '2'))).toBe(true);
        expect(xlr.emitter.emit).toHaveBeenCalledWith('widgetEnd', 1);
        expect(xlr.emitter.emit).toHaveBeenCalledWith('widgetStart', 2);

        // It runs for its own duration, then the cycle repeats
        await vi.advanceTimersByTimeAsync(8_000);
        expect(region.complete).toBe(true);
        expect(region.currMedia).toBe(embedded);
        expect(isShownWithContent($widget(region, '1'))).toBe(true);
    });

    it('shows the next widget when it expires after the next one is preloaded', async () => {
        const { region } = playRegion([
            { id: '1', type: 'embedded', duration: 30 },
            { id: '2', type: 'text', duration: 8 },
        ]);

        // Past the preload point (half the duration less 2 s)
        await vi.advanceTimersByTimeAsync(20_000);
        region.mediaObjects[0].expire();
        await vi.advanceTimersByTimeAsync(100);

        expect(region.currMedia).toBe(region.mediaObjects[1]);
        expect(isShownWithContent($widget(region, '2'))).toBe(true);
    });

    it('does nothing once the widget has already ended', async () => {
        const { region } = playRegion([
            { id: '1', type: 'embedded', duration: 10 },
            { id: '2', type: 'text', duration: 8 },
        ]);
        const embedded = region.mediaObjects[0];

        await vi.advanceTimersByTimeAsync(10_100);
        expect(region.currMedia).toBe(region.mediaObjects[1]);

        embedded.expire();
        await vi.advanceTimersByTimeAsync(100);
        expect(region.currMedia).toBe(region.mediaObjects[1]);
    });
});
