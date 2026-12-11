/*
 * A Local Video widget plays a video file that is already on the display, from the
 * path or URL in its uri option (the file is not downloaded from the CMS).
 * xibosignage/electron-player#269: it showed an empty region on the Electron player.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('video.js', () => import('./fakeVideojs'));

import Region from '../src/Modules/Region/Region';
import { composeLocalVideoUrl } from '../src/Modules/Generators/Generators';
import { created, resetFakeVideojs } from './fakeVideojs';

type LocalVideoXml = {
    // The CMS urlencodes uri options in the XLF, as PHP urlencode() does
    uri: string;
    mute?: boolean;
    scaleType?: 'aspect' | 'stretch';
    showFullScreen?: boolean;
    regionLoop?: boolean;
};

function regionXml(w: LocalVideoXml) {
    const xml = `<region id="1654" width="960" height="540" top="0" left="0" zindex="1">
        <options><loop>${w.regionLoop ? 1 : 0}</loop></options>
        <media id="2419" type="localvideo" render="native" duration="60" enableStat="1">
            <options>
                <uri>${w.uri}</uri>
                <scaleType>${w.scaleType ?? 'aspect'}</scaleType>
                <mute>${w.mute ? 1 : 0}</mute>
                <showFullScreen>${w.showFullScreen ? 1 : 0}</showFullScreen>
            </options>
        </media>
    </region>`;

    return new DOMParser().parseFromString(xml, 'text/xml').documentElement;
}

function playRegion(widget: LocalVideoXml, platform = 'electron') {
    const $layout = document.createElement('div');
    $layout.id = 'L-1';
    $layout.dataset.sequence = '0';
    document.body.appendChild($layout);

    const xlr: any = {
        config: { platform, appHost: 'http://localhost:9696/files/', config: {} },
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
        regionExpired: vi.fn(),
    };

    const region = new Region(layout, regionXml(widget), '1654', { idCounter: 0 } as any, xlr);
    region.index = 0;
    layout.regions.push(region);
    region.run();

    return { region, media: region.mediaObjects[0] };
}

const videoSource = (region: Region) =>
    region.html.querySelector('video source')?.getAttribute('src');

describe('Local Video widget on Electron', () => {
    beforeEach(() => {
        resetFakeVideojs();
        document.body.innerHTML = '';
    });

    it.each([
        // An absolute Linux path, as the CMS sends it (urlencoded)
        ['%2Fhome%2Fxibo%2FVideos%2Ftest.mp4', 'file:///home/xibo/Videos/test.mp4'],
        // ... and as an older CMS / hand-written XLF would send it
        ['/home/xibo/Videos/test.mp4', 'file:///home/xibo/Videos/test.mp4'],
        // Spaces and other characters are escaped in the file URL
        ['%2Fhome%2Fxibo%2FMy+Videos%2Ffilm+%231.mp4', 'file:///home/xibo/My%20Videos/film%20%231.mp4'],
        // A file URL is used as given
        ['file%3A%2F%2F%2Fhome%2Fxibo%2FVideos%2Ftest.mp4', 'file:///home/xibo/Videos/test.mp4'],
        // As is a web URL
        ['https%3A%2F%2Fexample.com%2Fvideos%2Ftest.mp4', 'https://example.com/videos/test.mp4'],
        ['http%3A%2F%2F192.168.1.10%2Ftest.webm', 'http://192.168.1.10/test.webm'],
    ])('plays %s as %s in a video.js player', (uri, expectedUrl) => {
        const { region, media } = playRegion({ uri });

        expect(media.url).toBe(expectedUrl);
        expect(region.html.querySelector('video')).not.toBeNull();
        expect(videoSource(region)).toBe(expectedUrl);

        // Started like any video: a video.js player is created for it
        expect(created).toHaveLength(1);
        expect(created[0].id).toBe(region.html.querySelector('video')!.id);
    });

    it('respects the scaleType, mute and showFullScreen options', () => {
        const { region, media } = playRegion({
            uri: '%2Fhome%2Fxibo%2FVideos%2Ftest.mp4',
            mute: true,
            scaleType: 'stretch',
            showFullScreen: true,
        });
        const $video = region.html.querySelector('video') as HTMLVideoElement;

        expect(media.muted).toBe(true);
        expect($video.style.objectFit).toBe('fill');
        // Full screen takes the layout's size rather than the region's
        expect($video.style.width).toBe('1920px');
        expect($video.style.height).toBe('1080px');
    });

    it('loops when it is the only widget in a looping region', () => {
        playRegion({ uri: '%2Fhome%2Fxibo%2FVideos%2Ftest.mp4', regionLoop: true });

        expect(created).toHaveLength(1);
        expect(created[0].looping).toBe(true);
    });
});

describe('Local Video widget on ChromeOS', () => {
    beforeEach(() => {
        resetFakeVideojs();
        document.body.innerHTML = '';
    });

    it('is left as it was: ChromeOS cannot read files on the device', () => {
        const { region } = playRegion({ uri: '%2Fhome%2Fxibo%2FVideos%2Ftest.mp4' }, 'chromeOS');

        expect(region.html.querySelector('video')).toBeNull();
        expect(created).toHaveLength(0);
    });
});

describe('composeLocalVideoUrl', () => {
    it.each([
        ['C%3A%5CVideos%5Cfilm.mp4', 'file:///C:/Videos/film.mp4'],
        ['C:\\Videos\\My film.mp4','file:///C:/Videos/My%20film.mp4'],
        ['%5C%5Cserver%5Cshare%5Cfilm.mp4', 'file://server/share/film.mp4'],
        ['/home/xibo/100%25 real.mp4', 'file:///home/xibo/100%2525%20real.mp4'],
        ['%2Fhome%2Fxibo%2F100%25+real.mp4', 'file:///home/xibo/100%25%20real.mp4'],
        ['', ''],
    ])('%s -> %s', (uri, expected) => {
        expect(composeLocalVideoUrl(uri)).toBe(expected);
    });
});
