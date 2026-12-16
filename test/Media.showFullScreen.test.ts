/*
 * A Video or Local Video widget with Show Full Screen covers the whole layout,
 * wherever its region is. xibosignage/xibo-layout-renderer#157: in a region that
 * was not at the layout's top left it was drawn at the layout's size but from the
 * region's own top left, so most of it was off screen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
