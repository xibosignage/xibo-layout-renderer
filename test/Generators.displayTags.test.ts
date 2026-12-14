/*
 * Display tags for HTML widgets: on every load of a widget's iframe, XLR calls
 * xiboIC.set(<widgetId>, 'displayTags', {...}) inside it.
 * xibosignage/electron-player#287, xibosignageltd/chromeos#405.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import Region from '../src/Modules/Region/Region';
import { setWidgetDisplayTags } from '../src/Modules/Generators/Generators';

type WidgetXml = { id: string; type: string; render: string; options?: string };

function buildRegion(widgets: WidgetXml[], displayTags?: Record<string, string>) {
    const media = widgets.map((w) => `
        <media id="${w.id}" type="${w.type}" render="${w.render}" duration="10">
            <options>${w.options ?? ''}</options>
        </media>`).join('');

    const xml = `<region id="1" width="1920" height="1080" top="0" left="0" zindex="1">
        <options><loop>0</loop></options>${media}
    </region>`;

    const xlr: any = {
        config: { platform: 'chromeos', appHost: 'http://localhost/', config: {}, displayTags },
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

    return { region, xlr };
}

/** Stand in for the widget document: a window whose xiboIC records what is set */
function fakeWidgetWindow(iframe: HTMLIFrameElement) {
    const store: Record<string, Record<string, any>> = {};
    const xiboIC = {
        set: vi.fn((widgetId: string, name: string, value: any) => {
            (store[widgetId] ??= {})[name] = value;
        }),
        get: (widgetId: string, name: string) => store[widgetId]?.[name],
    };

    Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: { xiboIC } });

    return xiboIC;
}

const load = (iframe: HTMLIFrameElement) => iframe.dispatchEvent(new Event('load'));

describe('Display tags for HTML widgets', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('sets the tags in every HTML widget when it loads', () => {
        const tags = { store: 'leeds-042', floor: '2' };
        const { region } = buildRegion([
            { id: '11', type: 'embedded', render: 'html' },
            { id: '12', type: 'text', render: 'html' },
            { id: '13', type: 'global', render: 'html' },
        ], tags);

        for (const media of region.mediaObjects) {
            const xiboIC = fakeWidgetWindow(media.iframe!);
            load(media.iframe!);

            expect(xiboIC.set).toHaveBeenCalledWith(media.id, 'displayTags', tags);
            expect(xiboIC.get(media.id, 'displayTags')).toEqual(tags);
        }
    });

    it('sends the tags as they are when the widget loads, not when it was prepared', () => {
        const { region, xlr } = buildRegion([{ id: '11', type: 'embedded', render: 'html' }], { store: 'old' });
        const media = region.mediaObjects[0];
        const xiboIC = fakeWidgetWindow(media.iframe!);

        xlr.config.displayTags = { store: 'new' };
        load(media.iframe!);
        expect(xiboIC.get('11', 'displayTags')).toEqual({ store: 'new' });

        // Shown again later, the widget gets the tags of that moment
        xlr.config.displayTags = { store: 'newer' };
        load(media.iframe!);
        expect(xiboIC.get('11', 'displayTags')).toEqual({ store: 'newer' });
    });

    it('sets an empty object when the display has no tags', () => {
        const { region } = buildRegion([{ id: '11', type: 'embedded', render: 'html' }]);
        const media = region.mediaObjects[0];
        const xiboIC = fakeWidgetWindow(media.iframe!);

        load(media.iframe!);

        expect(xiboIC.set).toHaveBeenCalledWith('11', 'displayTags', {});
    });

    it('gives the widget a copy, so it can not change the player\'s tags', () => {
        const tags = { store: 'leeds' };
        const { region } = buildRegion([{ id: '11', type: 'embedded', render: 'html' }], tags);
        const media = region.mediaObjects[0];
        const xiboIC = fakeWidgetWindow(media.iframe!);

        load(media.iframe!);
        xiboIC.get('11', 'displayTags').store = 'changed by widget';

        expect(tags.store).toBe('leeds');
    });

    it('does not touch a Webpage or an HTML Package', () => {
        const { region } = buildRegion([
            { id: '21', type: 'webpage', render: 'native', options: '<uri>https%3A%2F%2Fexample.com</uri><modeid>1</modeid>' },
            { id: '22', type: 'htmlpackage', render: 'native', options: '<nominatedfile>index.html</nominatedfile>' },
        ], { store: 'leeds' });

        for (const media of region.mediaObjects) {
            expect(media.iframe).toBeTruthy();
            const xiboIC = fakeWidgetWindow(media.iframe!);
            load(media.iframe!);

            expect(xiboIC.set).not.toHaveBeenCalled();
        }
    });

    it('does nothing when the widget has no xiboIC', () => {
        const { region } = buildRegion([{ id: '11', type: 'embedded', render: 'html' }], { store: 'leeds' });
        const iframe = region.mediaObjects[0].iframe!;
        Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: {} });

        expect(() => load(iframe)).not.toThrow();
    });

    it('ignores a cross-origin widget it can not reach', () => {
        const { region } = buildRegion([{ id: '11', type: 'embedded', render: 'html' }], { store: 'leeds' });
        const media = region.mediaObjects[0];
        const crossOrigin = new Proxy({}, {
            get() {
                throw new DOMException('Blocked a frame from accessing a cross-origin frame.', 'SecurityError');
            },
        });
        Object.defineProperty(media.iframe!, 'contentWindow', { configurable: true, value: crossOrigin });

        expect(() => setWidgetDisplayTags(media.iframe!, media)).not.toThrow();
        expect(() => load(media.iframe!)).not.toThrow();
    });
});
