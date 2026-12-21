/*
 * Display tags in an Open Natively Webpage URL: [[tagName]] is replaced with the
 * display's tag value, encoded, and a tag the display does not have stays as it is.
 * xibosignage/electron-player#287, xibosignageltd/chromeos#405.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import Region from '../src/Modules/Region/Region';

/** The URL a Webpage widget resolves to, with the given mode and display tags */
function webpageUrl(uri: string, modeId: string, displayTags?: Record<string, string>) {
    const xml = `<region id="1" width="1920" height="1080" top="0" left="0" zindex="1">
        <options><loop>0</loop></options>
        <media id="10" type="webpage" render="native" duration="10">
            <options>
                <uri>${encodeURIComponent(uri)}</uri>
                <modeid>${modeId}</modeid>
            </options>
        </media>
    </region>`;

    const xlr: any = {
        config: { platform: 'electron', appHost: 'http://localhost/', config: {}, displayTags },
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
        html: document.createElement('div'),
        isOverlay: false,
        regions: [],
        loadIframe: vi.fn(),
        regionExpired: vi.fn(),
    };

    const element = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
    const region = new Region(layout, element, '1', { idCounter: 0 } as any, xlr);

    return region.mediaObjects[0].url;
}

describe('Display tags in a Webpage URL', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('replaces a tag the display has with its value', () => {
        expect(webpageUrl('https://example.com/menu?store=[[store]]', '1', { store: 'leeds-042' }))
            .toBe('https://example.com/menu?store=leeds-042');
    });

    it('leaves a tag the display does not have in place, brackets included', () => {
        expect(webpageUrl('https://example.com/?store=[[store]]&floor=[[floor]]', '1', { store: 'leeds' }))
            .toBe('https://example.com/?store=leeds&floor=[[floor]]');
    });

    it('leaves the URL unchanged when the display has no tags', () => {
        expect(webpageUrl('https://example.com/?store=[[store]]', '1'))
            .toBe('https://example.com/?store=[[store]]');
    });

    it('substitutes an empty string for a tag with no value', () => {
        expect(webpageUrl('https://example.com/?floor=[[floor]]', '1', { floor: '' }))
            .toBe('https://example.com/?floor=');
    });

    it('encodes the value, so it can not break the URL', () => {
        expect(webpageUrl('https://example.com/?name=[[name]]#top', '1', { name: 'Fish & Chips #1' }))
            .toBe('https://example.com/?name=Fish%20%26%20Chips%20%231#top');
    });

    it('does not substitute tags in a Webpage that is not opened natively', () => {
        for (const modeId of ['2', '3']) {
            expect(webpageUrl('https://example.com/?store=[[store]]', modeId, { store: 'leeds' }))
                .not.toContain('store=leeds');
        }
    });
});
