/*
 * A Video or Local Video widget with Show Full Screen covers the whole layout,
 * wherever its region is. xibosignage/xibo-layout-renderer#157: in a region that
 * was not at the layout's top left it was drawn at the layout's size but from the
 * region's own top left, so most of it was off screen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import Layout from '../src/Modules/Layout/Layout';
import Region from '../src/Modules/Region/Region';
import { compassPoints, flyTransitionKeyframes } from '../src/Modules/Transitions/Transitions';

// A 1920x1080 layout drawn in a 1536x864 window, as on the display in the issue
const SCALE = 0.8;
const LAYOUT_W = 1920 * SCALE;
const LAYOUT_H = 1080 * SCALE;

type Box = { left: number; top: number; width: number; height: number };
type Widget = { type?: 'video' | 'localvideo' | 'image'; showFullScreen?: boolean };

function mediaXml(id: number, w: Widget) {
    const type = w.type ?? 'video';
    const uri = type === 'localvideo' ? '%2Fhome%2Fxibo%2FVideos%2Ftest.mp4' : `${id}.mp4`;

    return `<media id="${id}" type="${type}" render="native" duration="10" fileId="${id}">
        <options>
            <uri>${uri}</uri>
            <showFullScreen>${w.showFullScreen ? 1 : 0}</showFullScreen>
        </options>
    </media>`;
}

function playRegion(position: { left: number; top: number }, widgets: Widget[]) {
    const $layout = document.createElement('div');
    $layout.id = 'L-1';
    $layout.dataset.sequence = '0';
    document.body.appendChild($layout);

    const xlr: any = {
        config: { platform: 'electron', appHost: 'http://localhost:9696/files/', config: {} },
        emitter: { emit: vi.fn() },
        playlistCycleGroupSequence: new Map(),
        playlistCycleGroupPlays: new Map(),
    };

    const layout: any = {
        id: 1,
        layoutId: 1,
        containerName: 'L-1',
        index: 0,
        scaleFactor: SCALE,
        sWidth: LAYOUT_W,
        sHeight: LAYOUT_H,
        bgImage: '',
        html: $layout,
        isOverlay: false,
        allEnded: false,
        regions: [],
        actionController: undefined,
        drawer: null,
        regionExpired: vi.fn(),
    };

    const xml = `<region id="7" width="960" height="1020" top="${position.top}" left="${position.left}" zindex="1">
        <options><loop>0</loop></options>
        ${widgets.map((w, i) => mediaXml(100 + i, w)).join('')}
    </region>`;

    const region = new Region(
        layout,
        new DOMParser().parseFromString(xml, 'text/xml').documentElement,
        '7',
        { idCounter: 0 } as any,
        xlr,
    );
    region.index = 0;
    layout.regions.push(region);
    region.run();

    return region;
}

const px = (value: string) => Number.parseFloat(value || '0');

/** Where an element inside a region is drawn, relative to the layout's top left */
function boxInLayout(region: Region, $el: HTMLElement): Box {
    // An absolutely positioned box is moved by both its left/top and its margins
    return {
        left: px(region.html.style.left) + px($el.style.left) + px($el.style.marginLeft),
        top: px(region.html.style.top) + px($el.style.top) + px($el.style.marginTop),
        width: px($el.style.width),
        height: px($el.style.height),
    };
}

/** The element video.js draws: the wrapper it builds around the <video> */
function videoBox(region: Region): Box {
    const $wrapper = region.html.querySelector('.video-js') as HTMLElement;
    const $video = $wrapper.querySelector('video') as HTMLVideoElement;

    // The <video> fills the wrapper from its top left; only the wrapper is offset
    expect(px($video.style.left)).toBe(0);
    expect(px($video.style.top)).toBe(0);
    expect(px($video.style.marginLeft)).toBe(0);
    expect(px($video.style.marginTop)).toBe(0);

    return boxInLayout(region, $wrapper);
}

const wholeLayout: Box = { left: 0, top: 0, width: LAYOUT_W, height: LAYOUT_H };

describe('Show Full Screen video', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('covers the layout from its top left when its region is not at the top left', () => {
        // The region from the issue: at 960,60 in the layout, so 768,48 on screen
        const region = playRegion({ left: 960, top: 60 }, [{ showFullScreen: true }]);

        expect(videoBox(region)).toEqual(wholeLayout);
    });

    it('covers the layout when its region is at the top left', () => {
        const region = playRegion({ left: 0, top: 0 }, [{ showFullScreen: true }]);

        expect(videoBox(region)).toEqual(wholeLayout);
    });

    it('offsets with margins, leaving left/top to the Fly transitions', () => {
        const region = playRegion({ left: 960, top: 60 }, [{ showFullScreen: true }]);
        const $wrapper = region.html.querySelector('.video-js') as HTMLElement;

        expect($wrapper.style.marginLeft).toBe(`${-960 * SCALE}px`);
        expect($wrapper.style.marginTop).toBe(`${-60 * SCALE}px`);
        expect($wrapper.style.left).toBe('');
        expect($wrapper.style.top).toBe('');
    });

    it.each(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as compassPoints[])(
        'still covers the layout where a Fly %s transition leaves left/top',
        (direction) => {
            const region = playRegion({ left: 960, top: 60 }, [{ showFullScreen: true }]);
            const media = region.mediaObjects[0];
            const $wrapper = region.html.querySelector('.video-js') as HTMLElement;
            const size = { width: media.divWidth, height: media.divHeight };

            // jsdom has no Web Animations. A Fly animation has fill: 'forwards', so its
            // left/top override the inline ones: apply the values it holds at rest, at the
            // end of a Fly in and at the start of a Fly out.
            const rest = [
                flyTransitionKeyframes({ trans: 'in', direction, ...size }).to,
                flyTransitionKeyframes({ trans: 'out', direction, ...size }).from,
            ];

            for (const frame of rest) {
                for (const [prop, value] of Object.entries(frame)) {
                    $wrapper.style.setProperty(prop, String(value));
                }

                expect(videoBox(region)).toEqual(wholeLayout);
            }
        },
    );

    it('does the same for a Local Video', () => {
        const region = playRegion({ left: 960, top: 60 }, [{ type: 'localvideo', showFullScreen: true }]);

        expect(videoBox(region)).toEqual(wholeLayout);
    });

    it('leaves a video that is not full screen inside its region', () => {
        const region = playRegion({ left: 960, top: 60 }, [{}]);

        expect(videoBox(region)).toEqual({
            left: 960 * SCALE,
            top: 60 * SCALE,
            width: 960 * SCALE,
            height: 1020 * SCALE,
        });
    });

    it('gives the next widget in the region back the region size and position', () => {
        const region = playRegion({ left: 960, top: 60 }, [{ showFullScreen: true }, { type: 'image' }]);
        const next = region.mediaObjects[1];

        expect(boxInLayout(region, next.html as HTMLElement)).toEqual({
            left: 960 * SCALE,
            top: 60 * SCALE,
            width: 960 * SCALE,
            height: 1020 * SCALE,
        });
    });
});

describe('Show Full Screen video in a layout parsed from its XLF', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="screen_container"></div>';
    });

    /**
     * R1 at 0,0: a full-screen Video with a Fly in transition, then a Text widget.
     * R2 at the top right: a Text widget. Neither Text sets Show Full Screen or a transition.
     */
    function playLayout() {
        const $screen = document.getElementById('screen_container') as HTMLElement;
        Object.defineProperty($screen, 'offsetWidth', { value: LAYOUT_W });
        Object.defineProperty($screen, 'offsetHeight', { value: LAYOUT_H });

        const text = (id: number) => `<media id="${id}" type="text" render="html" duration="10" fileId="${id}">
            <options><effect>none</effect></options>
        </media>`;

        const xlf = `<layout width="1920" height="1080" bgcolor="#000000">
            <region id="1" width="960" height="540" top="0" left="0" zindex="1">
                <options><loop>0</loop></options>
                <media id="101" type="video" render="native" duration="10" fileId="101">
                    <options>
                        <uri>101.mp4</uri>
                        <loop>0</loop>
                        <mute>1</mute>
                        <showFullScreen>1</showFullScreen>
                        <transIn>fly</transIn>
                        <transInDuration>1000</transInDuration>
                        <transInDirection>E</transInDirection>
                    </options>
                </media>
                ${text(102)}
            </region>
            <region id="2" width="960" height="540" top="0" left="960" zindex="1">
                <options><loop>0</loop></options>
                ${text(201)}
            </region>
        </layout>`;

        const xlr: any = {
            config: { platform: 'electron', appHost: 'http://localhost:9696/files/', config: {} },
            emitter: { emit: vi.fn() },
            playlistCycleGroupSequence: new Map(),
            playlistCycleGroupPlays: new Map(),
        };

        return new Layout(
            { id: 1, layoutId: 1, index: 0 } as any,
            { idCounter: 0 } as any,
            xlr,
            new DOMParser().parseFromString(xlf, 'text/xml'),
        );
    }

    it('keeps the video full screen and the widgets after it in their own regions', () => {
        const layout = playLayout();
        const [r1, r2] = layout.regions as Region[];
        const [video, textAfterVideo] = r1.mediaObjects;
        const [textInR2] = r2.mediaObjects;

        expect(layout.scaleFactor).toBe(SCALE);
        expect(boxInLayout(r1, video.html as HTMLElement)).toEqual(wholeLayout);

        const r1Box = { left: 0, top: 0, width: 960 * SCALE, height: 540 * SCALE };
        const r2Box = { left: 960 * SCALE, top: 0, width: 960 * SCALE, height: 540 * SCALE };
        expect(boxInLayout(r1, textAfterVideo.html as HTMLElement)).toEqual(r1Box);
        expect(boxInLayout(r2, textInR2.html as HTMLElement)).toEqual(r2Box);

        // The video's options stay its own: none reach the regions or the Text widgets
        for (const options of [r1.options, r2.options, textAfterVideo.options, textInR2.options]) {
            expect(options).not.toHaveProperty('showfullscreen');
            expect(options).not.toHaveProperty('transin');
            expect(options).not.toHaveProperty('uri');
        }
        expect(video.options).toMatchObject({ showfullscreen: '1', transin: 'fly' });
    });
});


/*
 * xibosignage/xibo-layout-renderer#164: each region is its own stacking context, so a
 * full-screen video stayed under any region on a higher layer, and under a region on the
 * same layer drawn after its own.
 */
describe('Show Full Screen video above the other regions', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="screen_container"></div>';
    });

    /**
     * R1: a Video (full screen unless told otherwise), then a Text widget.
     * R2 and R3: a Text widget each, on the layers given.
     */
    function playLayout(layers: { r1: number; r2: number; r3: number }, showFullScreen = true) {
        const $screen = document.getElementById('screen_container') as HTMLElement;
        Object.defineProperty($screen, 'offsetWidth', { value: LAYOUT_W });
        Object.defineProperty($screen, 'offsetHeight', { value: LAYOUT_H });

        const text = (id: number) => `<media id="${id}" type="text" render="html" duration="10" fileId="${id}">
            <options><effect>none</effect></options>
        </media>`;

        const xlf = `<layout width="1920" height="1080" bgcolor="#000000">
            <region id="1" width="960" height="540" top="540" left="960" zindex="${layers.r1}">
                <options><loop>0</loop></options>
                <media id="101" type="video" render="native" duration="10" fileId="101">
                    <options>
                        <uri>101.mp4</uri>
                        <mute>1</mute>
                        <showFullScreen>${showFullScreen ? 1 : 0}</showFullScreen>
                    </options>
                </media>
                ${text(102)}
            </region>
            <region id="2" width="960" height="540" top="0" left="0" zindex="${layers.r2}">
                <options><loop>0</loop></options>
                ${text(201)}
            </region>
            <region id="3" width="960" height="540" top="0" left="960" zindex="${layers.r3}">
                <options><loop>0</loop></options>
                ${text(301)}
            </region>
        </layout>`;

        const xlr: any = {
            config: { platform: 'electron', appHost: 'http://localhost:9696/files/', config: {} },
            emitter: { emit: vi.fn() },
            playlistCycleGroupSequence: new Map(),
            playlistCycleGroupPlays: new Map(),
        };

        const layout = new Layout(
            { id: 1, layoutId: 1, index: 0 } as any,
            { idCounter: 0 } as any,
            xlr,
            new DOMParser().parseFromString(xlf, 'text/xml'),
        );
        for (const region of layout.regions) {
            region.run();
        }

        return layout.regions as Region[];
    }

    const zIndexOf = (region: Region) => Number(region.html.style.zIndex);

    it('is drawn above a region on a higher layer', () => {
        const [r1, r2, r3] = playLayout({ r1: 1, r2: 5, r3: 3 });

        expect(zIndexOf(r1)).toBeGreaterThan(zIndexOf(r2));
        expect(zIndexOf(r1)).toBeGreaterThan(zIndexOf(r3));
    });

    it('is drawn above a region on the same layer drawn after it', () => {
        const [r1, r2, r3] = playLayout({ r1: 2, r2: 2, r3: 2 });

        expect(zIndexOf(r1)).toBeGreaterThan(zIndexOf(r2));
        expect(zIndexOf(r1)).toBeGreaterThan(zIndexOf(r3));
    });

    it('leaves the other regions on their own layers', () => {
        const [, r2, r3] = playLayout({ r1: 1, r2: 5, r3: 3 });

        expect(zIndexOf(r2)).toBe(5);
        expect(zIndexOf(r3)).toBe(3);
    });

    it('puts its region back on its own layer for the next widget', () => {
        const [r1] = playLayout({ r1: 1, r2: 5, r3: 3 });

        r1.playNextMedia();

        expect(r1.currMedia?.id).toBe('102');
        expect(zIndexOf(r1)).toBe(1);
    });

    it('leaves the region of a video that is not full screen on its own layer', () => {
        const [r1] = playLayout({ r1: 1, r2: 5, r3: 3 }, false);

        expect(zIndexOf(r1)).toBe(1);
    });
});
