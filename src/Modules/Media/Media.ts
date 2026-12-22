/*
 * Copyright (C) 2026 Xibo Signage Ltd
 *
 * Xibo - Digital Signage - https://xibosignage.com
 *
 * This file is part of Xibo.
 *
 * Xibo is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Lesser General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * any later version.
 *
 * Xibo is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Lesser General Public License for more details.
 *
 * You should have received a copy of the GNU Lesser General Public License
 * along with Xibo.  If not, see <http://www.gnu.org/licenses/>.
 */
import { createNanoEvents, Emitter } from 'nanoevents';
import Player from "video.js/dist/types/player";
import videojs from "video.js";

import { OptionsType } from '../../Types/Layout';
import { IRegion } from '../../Types/Region';
import { IMedia, MediaState } from '../../Types/Media';
import {
    capitalizeStr,
    composeHtmlPackageUrl,
    composeMediaUrl,
    composeResourceUrl,
    composeResourceUrlByPlatform,
    getMediaId,
    nextId,
    createMediaElement,
    loadIframeAfterLayout,
} from '../Generators';
import { compassPoints, flyTransitionKeyframes, transitionElement, TransitionElementOptions } from '../Transitions';
import { AudioMedia } from './AudioMedia';
import { IXlr } from '../../Types/XLR';
import { IMediaEvents } from "../../Types/Events";
import { BlobLoader, elementSummary, layoutSummary, mediaSummary, playerSummary, regionSummary } from "../../Lib";

import 'video.js/dist/video-js.min.css';
import { IVideoMediaHandler, VideoMedia, vjsDefaultOptions } from "./VideoMedia";
import { ConsumerPlatform } from "../../Types/Platform";

export class Media implements IMedia {
    attachedAudio: boolean = false;
    checkIframeStatus: boolean = false;
    containerName: string = '';
    divHeight: number = 0;
    divWidth: number = 0;
    duration: number = 0;
    emitter: Emitter<IMediaEvents> = createNanoEvents<IMediaEvents>();
    enableStat: boolean = false;
    fileId: string = '';
    finished: boolean = false;
    fromDt: string = '';
    html: HTMLElement | null = null;
    id: string = '';
    idCounter: number = 0;
    iframe: HTMLIFrameElement | null = null;
    iframeName: string = '';
    index: number = 0;
    loadIframeOnRun: boolean = false;
    loop: boolean = false;
    mediaId: string = '';
    mediaType: string = '';
    muted?: boolean = false;
    options: OptionsType & {
        [k: string]: any;
    } = <OptionsType>{};
    player?: Player = undefined;
    ready: boolean = true;
    region: IRegion = <IRegion>{};
    resourceRegionId: string = '';
    render: string = 'html';
    schemaVersion: string = '1';
    singlePlay: boolean = false;
    state: MediaState = MediaState.IDLE;
    tempSrc: string = '';
    timeoutId: ReturnType<typeof setTimeout> = setTimeout(() => { }, 0);
    toDt: string = '';
    type: string = '';
    uri: string = '';
    url: string | null = null;
    useDuration: boolean = false;
    xml: Element | null = null;
    videoHandler?: IVideoMediaHandler;

    mediaTimer: ReturnType<typeof setTimeout> | undefined;
    sspImpressionUrls: string[] | undefined = undefined;
    sspErrorUrls: string[] | undefined = undefined;
    playlistParentWidgetId: string = '';
    playlistDisplayOrder: number = 0;
    playlistCyclePlayback: boolean = false;
    playlistPlayCount: number = 1;
    playlistIsRandom: boolean = false;
    private isSspWidget: boolean = false;
    private mediaTimeCount = 0;
    // Has the next media in the region been preloaded during this play?
    private nextMediaPrepared = false;
    private xlr: IXlr = <IXlr>{};
    private readonly statsBC = new BroadcastChannel('statsBC');
    private hasCommandExecuted: boolean;

    constructor(
        region: IRegion,
        mediaId: string,
        xml: Element,
        options: OptionsType,
        xlr: IXlr,
        resourceRegionId?: string
    ) {
        this.region = region;
        this.resourceRegionId = resourceRegionId || region.id;
        this.id = mediaId;
        this.mediaId = this.id;
        this.xml = xml;
        // Own copy: init() writes this widget's XLF options into it, and the region's
        // object is shared by every widget (they all ended up with the last one's options)
        this.options = { ...options };
        this.xlr = xlr;

        this.fileId = this.xml?.getAttribute('fileId') || '';
        // The id counter lives on the shared options so container names stay unique
        this.idCounter = nextId(options);
        this.containerName = `M-${this.id}-${this.idCounter}`;
        this.iframeName = `${this.containerName}-iframe`;
        this.mediaType = this.xml?.getAttribute('type') || '';
        this.render = this.xml?.getAttribute('render') || '';
        this.duration = parseInt(this.xml?.getAttribute('duration') as string) || 0;
        this.enableStat = this.xml?.getAttribute('enableStat') === '1';
        this.hasCommandExecuted = false;
        this.fromDt = this.xml?.getAttribute('fromDt') || '';
        this.toDt = this.xml?.getAttribute('toDt') || '';
        this.playlistParentWidgetId = this.xml?.getAttribute('parentWidgetId') || '';
        this.playlistDisplayOrder = parseInt(this.xml?.getAttribute('displayOrder') as string) || 0;
        this.playlistCyclePlayback = this.xml?.getAttribute('cyclePlayback') === '1';
        this.playlistPlayCount = Math.max(parseInt(this.xml?.getAttribute('playCount') as string) || 1, 1);
        this.playlistIsRandom = this.xml?.getAttribute('isRandom') === '1';

        this.on('start', (media: IMedia) => {
            if (media.state === MediaState.PLAYING) return;

            media.state = MediaState.PLAYING;
            if (media.mediaType === 'video') {
                // Only video media is started in a single-item overlay region. Loop it for as
                // long as the overlay is scheduled rather than ending it, as there is nothing
                // to replay it with once VideoMedia disposes it.
                const isHeldInOverlay = media.region.layout.isOverlay && media.region.totalMediaObjects === 1;

                if (isHeldInOverlay) {
                    media.loop = true;
                }

                media.videoHandler = VideoMedia(media, this.xlr);

                media.videoHandler.init();

                if (media.duration > 0 && !isHeldInOverlay) {
                    this.startMediaTimer(media);
                }
            } else if (media.mediaType === 'audio') {
                // The browser may refuse to play it at all. At natural length it then
                // never ends on its own, so time it; a set duration is timed below.
                AudioMedia(media, (blockedDurationS) => {
                    if (media.state === MediaState.PLAYING && media.duration === 0) {
                        this.startMediaTimer(media, blockedDurationS);
                    }
                }).init();
                if (media.duration > 0) {
                    this.startMediaTimer(media);
                }
            } else if (media.mediaType === 'shellcommand') {
                // Fire once per cycle unless loop is enabled, in which case re-fire every play.
                if (!this.hasCommandExecuted || this.loop) {
                    this.hasCommandExecuted = true;
                    this.emitCommand(media);
                }
                // Always run the timer so the layout advances and stats are recorded correctly.
                this.startMediaTimer(media);
            } else {
                this.startMediaTimer(media);
            }

            // Check if stats are enabled for the layout
            if (media.enableStat) {
                this.statsBC.postMessage({
                    action: 'START_STAT',
                    mediaId: parseInt(media.id),
                    layoutId: media.region.layout.id,
                    scheduleId: media.region.layout.scheduleId,
                    type: 'media',
                });
            }

            // Emit media/widget start event
            console.debug('Media::Emitter > Start - Calling widgetStart event');
            this.xlr.emitter.emit('widgetStart', parseInt(media.id));
        });

        this.on('end', (media: IMedia) => {
            if (media.state === MediaState.ENDED) return;
            media.state = MediaState.ENDED;

            if (this.mediaTimer) {
                clearTimeout(this.mediaTimer);
                this.mediaTimeCount = 0;
            }

            // Check if stats are enabled for the layout
            if (media.enableStat) {
                this.statsBC.postMessage({
                    action: 'END_STAT',
                    mediaId: parseInt(media.id),
                    layoutId: media.region.layout.id,
                    scheduleId: media.region.layout.scheduleId,
                    type: 'media',
                });
            }

            // Emit media/widget end event
            console.debug('Media::Emitter > End - Calling widgetEnd event', {
                mediaId: media.id,
                regionId: media.region.id,
                layoutId: media.region.layout.id,
            });
            this.xlr.emitter.emit('widgetEnd', parseInt(media.id));

            if (this.isSspWidget) {
                this.xlr.emitter.emit(
                    'sspWidgetEnd',
                    this.sspImpressionUrls ?? [],
                    this.sspErrorUrls ?? [],
                    this.sspImpressionUrls ? this.duration : 0,
                );
            }

            // Only advance the region if this media is still the active one.
            // A user-triggered next/prev action may have already moved currMedia
            // on, in which case the timer firing here would cause a double-advance.
            if (media === media.region.currMedia) {
                // A widget that ends before its preload point (xiboIC.expireNow, or a
                // shortened duration) has not prepared the next one yet
                this.prepareNextMediaOnce();
                media.region.playNextMedia();
            }
        });

        this.on('cancelled', (media: IMedia) => {
            if (media.state === MediaState.CANCELLED) return;
            media.state = MediaState.CANCELLED;

            if (this.mediaTimer) {
                clearTimeout(this.mediaTimer);
                this.mediaTimeCount = 0;
            }

            // Check if stats are enabled for the layout
            if (media.enableStat) {
                this.statsBC.postMessage({
                    action: 'END_STAT',
                    mediaId: parseInt(media.id),
                    layoutId: media.region.layout.id,
                    scheduleId: media.region.layout.scheduleId,
                    type: 'media',
                });
            }

            // Emit media/widget end event
            console.debug('Media::Emitter > End - Calling widgetEnd event', {
                mediaId: media.id,
                regionId: media.region.id,
                layoutId: media.region.layout.id,
            });
            this.xlr.emitter.emit('widgetEnd', parseInt(media.id));

            if (this.isSspWidget) {
                this.xlr.emitter.emit(
                    'sspWidgetEnd',
                    this.sspImpressionUrls ?? [],
                    this.sspErrorUrls ?? [],
                    this.sspImpressionUrls ? this.duration : 0,
                );
            }

            // Only advance the region if this media is still the active one.
            // A user-triggered next/prev action may have already moved currMedia
            // on, in which case the timer firing here would cause a double-advance.
            if (media === media.region.currMedia) {
                media.region.playNextMedia();
            }
        });

        // Initialize Media object
        this.init();
    }

    /**
     * @param durationS how long the media runs in seconds, read at each wakeup;
     * the widget's duration unless given
     */
    private startMediaTimer(media: IMedia, durationS: () => number = () => media.duration) {
        const startDurationS = durationS();
        // Always reset the counter so a media replayed after cancellation runs
        // for its full duration rather than the residual time left from the
        // previous play.
        this.mediaTimeCount = 0;

        const preloadTimeMs = 2000;
        let preloadTimeBufferMs = ((startDurationS * 1000) / 2) - preloadTimeMs;
        this.nextMediaPrepared = false;

        if (preloadTimeBufferMs < preloadTimeMs) {
            // Use media duration when preloadTimeBufferMs is less than the preloadTimeMs
            preloadTimeBufferMs = ((startDurationS / 2) * 1000);
        }

        console.debug('<><> XLR.debug >> [Media::startMediaTimer]', {
            preloadTimeMs,
            preloadTimeBufferMs,
            nextMediaPrepared: this.nextMediaPrepared,
            mediaDuration: startDurationS,
        });

        // Capture wall-clock start time so elapsed is measured from real time rather
        // than counted ticks. This prevents drift from JS event-loop scheduling jitter
        // accumulating across media items.
        const startTime = performance.now();

        // Self-rescheduling setTimeout: sleeps for exactly the remaining time to the
        // next meaningful event (preload or end) rather than polling on a fixed clock.
        // For a 10 s media item this is ~2 wakeups instead of ~50 with a 200 ms interval.
        const scheduleNext = () => {
            const elapsedTimeMs = performance.now() - startTime;
            // Re-read deadline each wakeup so extendWidgetDuration / setWidgetDuration
            // are picked up automatically — if the deadline moved forward the end check
            // below is false and we reschedule for the new remaining time.
            const deadlineMs = durationS() * 1000;

            // Keep mediaTimeCount in whole seconds for backward-compat with any
            // external code that reads it (e.g. stats).
            this.mediaTimeCount = Math.floor(elapsedTimeMs / 1000);

            // Trigger preload when we reach the buffer point
            if (elapsedTimeMs >= preloadTimeBufferMs) {
                this.prepareNextMediaOnce();
            }

            // Compare against wall-clock elapsed rather than tick count so the end
            // fires at the true deadline.
            if (elapsedTimeMs >= deadlineMs) {
                console.debug('??? XLR.debug >> Media::startMediaTimer: emit>end: on media ' + media.id + ' of Region ' + media.region.regionId);

                console.debug('??? XLR.debug >> Media::startMediaTimer - Media::Emitter > End', {
                    currentLayout: layoutSummary(this.xlr.currentLayout),
                    media: mediaSummary(media),
                    region: regionSummary(media.region),
                    layout: layoutSummary(media.region.layout),
                })

                media.emitter.emit('end', media);

                if (media.mediaType === 'video') {
                    // Dispose the video media, unless the region is holding it on its
                    // last frame (the layout disposes it when it ends) or animating it
                    // out (the region disposes it once the transition finishes).
                    console.debug(`??? XLR.debug >> VideoMedia::stop - ${capitalizeStr(media.mediaType)} for media > ${media.id} has ended playing . . .`);
                    if (media.videoHandler !== undefined) {
                        if (media.region.isFrozenOn(media) || media.region.willTransitionOut(media)) {
                            media.videoHandler.hold();
                        } else {
                            media.videoHandler.stop(true);
                        }
                    }
                }
                return; // done — no reschedule
            }

            // Sleep until the sooner of: preload trigger or end deadline.
            let nextFireMs = deadlineMs - elapsedTimeMs;
            if (!this.nextMediaPrepared && this.region.totalMediaObjects > 1) {
                const preloadRemaining = preloadTimeBufferMs - elapsedTimeMs;
                if (preloadRemaining > 0) {
                    nextFireMs = Math.min(nextFireMs, preloadRemaining);
                }
            }

            // Floor at 50 ms to avoid a tight spin if we overshoot the deadline slightly.
            this.mediaTimer = setTimeout(scheduleNext, Math.max(nextFireMs, 50));
        };

        // First fire: wake at whichever event comes first.
        const firstFireMs = (this.region.totalMediaObjects > 1)
            ? Math.min(preloadTimeBufferMs, startDurationS * 1000)
            : startDurationS * 1000;

        this.mediaTimer = setTimeout(scheduleNext, Math.max(firstFireMs, 50));

        console.debug('startMediaTimer: Showing Media ' + media.id + ' for ' + startDurationS + 's of Region ' + media.region.regionId);
    };

    /**
     * Preload the next media in the region, once per play of this media.
     */
    private prepareNextMediaOnce() {
        if (this.nextMediaPrepared || this.region.totalMediaObjects <= 1) return;
        this.nextMediaPrepared = true;
        this.region.prepareNextMedia();
    }

    private on<E extends keyof IMediaEvents>(event: E, callback: IMediaEvents[E]) {
        return this.emitter.on(event, callback);
    };

    private init() {
        const mediaOptions = this.xml?.getElementsByTagName('options');

        if (mediaOptions) {
            for (let _options of Array.from(mediaOptions)) {
                // Get options
                const _mediaOptions = _options.children;
                for (let mediaOption of Array.from(_mediaOptions)) {
                    this.options[mediaOption.nodeName.toLowerCase()] = mediaOption.textContent;
                }
            }
        }

        // Check for options.uri and add it to media
        if (Boolean(this.options['uri'])) {
            this.uri = this.options['uri'];
        }

        // Show in fullscreen?
        if (this.options.showfullscreen === "1") {
            // Set dimensions as the layout ones
            this.divWidth = this.region.layout.sWidth;
            this.divHeight = this.region.layout.sHeight;
        } else {
            // Set dimensions as the region ones
            this.divWidth = this.region.sWidth;
            this.divHeight = this.region.sHeight;
        }

        const resourceUrlParams: any = {
            ...this.xlr.config.config,
            regionOptions: this.region.options,
            layoutId: this.region.layout.layoutId,
            regionId: this.resourceRegionId,
            mediaId: this.id,
            fileId: this.fileId,
            scaleFactor: this.region.layout.scaleFactor,
            uri: this.uri,
            isGlobalContent: this.mediaType === 'global',
            isImageOrVideo: this.mediaType === 'image' || this.mediaType === 'video',
            isAudio: this.mediaType === 'audio',
            render: this.render,
            modeid: this.options['modeid'],
            // XLF option node names are lower-cased when parsed above, so the
            // CMS property "nominatedFile" arrives as "nominatedfile".
            nominatedFile: this.options['nominatedfile'],
        };

        if (this.mediaType === 'image' ||
            this.mediaType === 'video' ||
            this.mediaType === 'localvideo' ||
            this.mediaType === 'webpage' ||
            this.mediaType === 'htmlpackage'
        ) {
            resourceUrlParams.mediaType = this.mediaType;
        }

        // SSP widget: URL is not known until the consumer resolves an ad at play-time.
        // Skip all URL composition and leave url as null.
        if (this.mediaType === 'ssp') {
            this.url = null;
            this.isSspWidget = true;
        } else {
            let tmpUrl = '';

            if (this.mediaType === 'htmlpackage') {
                // HTML Package: the consumer extracts the .htz locally and serves the
                // result itself, so the URL has the same shape on every platform and
                // only the base differs (config.htmlPackageUrl).
                tmpUrl = composeHtmlPackageUrl(this.xlr.config, resourceUrlParams);
            } else if (this.xlr.config.platform === ConsumerPlatform.CMS) {
                tmpUrl = composeResourceUrlByPlatform(this.xlr.config, resourceUrlParams);
            } else if (this.xlr.config.platform === ConsumerPlatform.CHROMEOS) {
                tmpUrl = composeResourceUrl(this.xlr.config, resourceUrlParams);

                if (this.mediaType === 'image' || this.mediaType === 'video' || this.mediaType === 'audio') {
                    tmpUrl = composeMediaUrl(resourceUrlParams);

                    // this is an SSP Layout
                    if (this.region.layout.layoutId === -1) {
                        tmpUrl = this.uri;
                    }
                }
            } else if (this.xlr.config.platform === ConsumerPlatform.ELECTRON) {
                tmpUrl = composeResourceUrlByPlatform(this.xlr.config, resourceUrlParams);

                // this is an SSP Layout
                if (this.region.layout.layoutId === -1) {
                    tmpUrl = this.uri;
                }

                // A Local Video plays exactly like a Video, only from its own path or URL
                if (this.mediaType === 'localvideo') {
                    this.mediaType = 'video';
                }
            }

            // Open Natively webpage: decode the URI then substitute [[tagName]] placeholders.
            // A tag value is typed by hand, so it is encoded: an unescaped & or # would cut the
            // URL short. A tag this display does not have stays as it is, brackets included.
            if (this.mediaType === 'webpage' && this.options['modeid'] === '1') {
                const displayTags = this.xlr.config.displayTags ?? {};
                tmpUrl = decodeURIComponent(this.uri).replace(/\[\[(\w+)\]\]/g, (match, key) =>
                    Object.prototype.hasOwnProperty.call(displayTags, key)
                        ? encodeURIComponent(displayTags[key])
                        : match
                );
            }

            this.url = tmpUrl;

        }

        // Loop if media has loop, or if region has loop and a single media
        this.loop =
            this.options['loop'] == '1' ||
            (this.region.options['loop'] == '1' && this.region.totalMediaObjects == 1);

        this.html = createMediaElement(this);
    }

    expire(): void {
        console.debug('[XLR::Media] expire() called for media', {
            mediaId: this.id,
            regionId: this.region.id,
            layoutId: this.region.layout.id,
        });

        if (this.state !== MediaState.PLAYING) return;
        if (this.mediaTimer) {
            clearTimeout(this.mediaTimer);
            this.mediaTimer = undefined;
        }
        this.emitter.emit('end', this);
    }

    run() {
        let transInDuration = 1;
        let transInDirection: compassPoints = 'E';

        if (Boolean(this.options['transinduration'])) {
            transInDuration = Number(this.options.transinduration);
        }

        if (Boolean(this.options['transindirection'])) {
            transInDirection = this.options.transindirection;
        }

        let defaultTransInOptions: TransitionElementOptions = { duration: transInDuration };
        let transIn = transitionElement('defaultIn', { duration: defaultTransInOptions.duration });

        if (Boolean(this.options['transin'])) {
            let transInName = this.options['transin'];

            if (transInName === 'fly') {
                transInName = `${transInName}In`;
                defaultTransInOptions.keyframes = flyTransitionKeyframes({
                    trans: 'in',
                    direction: transInDirection,
                    height: this.divHeight,
                    width: this.divWidth,
                });
            }

            transIn = transitionElement(transInName, defaultTransInOptions);
        }

        const showCurrentMedia = () => {
            const mediaId = getMediaId(<IMedia>{ mediaType: this.mediaType, containerName: this.containerName });
            const $region = this.region.html;
            let $media = $region.querySelector('.' + mediaId) as (HTMLElement | null);

            if (!$media) {
                $media = getNewMedia();
            }

            console.debug('??? XLR.debug >> Media run - show current media:', {
                inDOM: document.body.contains($media),
                mediaId,
                el: elementSummary($media),
                media: mediaSummary(this),
            });

            if ($media) {
                // Above the other regions while full screen, back on its layer otherwise
                this.region.setFullScreen(this.options.showfullscreen === '1');

                if (this.mediaType === 'video') {
                    console.debug('??? XLR.debug >> Media.run() > showCurrentMedia() - Video media::START', {
                        mediaPlayer: playerSummary(this.player),
                        el: elementSummary(this.player?.el_ as Element | undefined),
                    });

                    // Make sure that vjs is available on the media
                    // Else, re-initialize
                    if (this.player !== undefined) {
                        const existingPlayer = videojs(mediaId);

                        if (existingPlayer) {
                            this.player = existingPlayer;
                        } else {
                            if (this.player.isDisposed_) {
                                this.player = undefined;
                                this.player = videojs(mediaId, {
                                    ...vjsDefaultOptions({
                                        errorDisplay: this.xlr.config.platform !== ConsumerPlatform.CHROMEOS,
                                        loop: this.loop,
                                    }),
                                })
                            }
                        }
                    }

                    console.debug('??? XLR.debug >> Media.run() > showCurrentMedia() - Video media::END', {
                        mediaPlayer: playerSummary(this.player),
                        el: elementSummary(this.player?.el_ as Element | undefined),
                    });

                    if (this.player !== undefined && this.player.el_ !== null) {
                        (this.player.el() as HTMLElement).style.setProperty('visibility', 'visible');
                        (this.player.el() as HTMLElement).style.setProperty('z-index', '10');
                        (this.player.el() as HTMLElement).style.setProperty('opacity', '1');
                    }
                } else {
                    console.debug('??? XLR.debug >> Media::run() > showCurrentMedia', {
                        mediaType: this.mediaType,
                        render: this.render,
                        el: elementSummary($media),
                        state: this.state,
                    })
                    $media.style.setProperty('visibility', 'visible');
                    $media.style.setProperty('z-index', '10');
                    $media.style.setProperty('opacity', '1');
                }

                if (Boolean(this.options['transin'])) {
                    $media.animate(transIn.keyframes, transIn.timing);
                }

                // A single-item overlay region just holds its media, but a video still needs
                // 'start' to initialise and play it, or its black video.js box is all that shows.
                if (!this.region.layout.isOverlay ||
                    (this.region.layout.isOverlay && this.region.totalMediaObjects > 1) ||
                    this.mediaType === 'video'
                ) {
                    this.emitter.emit('start', <IMedia>this);
                }
            }
        };
        const getNewMedia = (): HTMLElement | null => {
            const $region = this.region.html;
            // Re-insert the element whenever it is missing from the DOM. This covers:
            //   1. Region completed early but the layout is still running (freeze last frame).
            //   2. Backward navigation — the previous media's element was removed by the
            //      removeOldMedia setTimeout in transitionNodes.
            if (this.html) {
                // Re-inserting reloads the iframe, so defer that load until it is laid out
                const hasIframe = this.iframe !== null && this.html.contains(this.iframe);
                if (hasIframe) {
                    this.iframe!.removeAttribute('src');
                }
                $region.insertBefore(this.html as Node, $region.lastElementChild);
                if (hasIframe) {
                    loadIframeAfterLayout(this.iframe);
                }
                return this.html as HTMLElement;
            }
            return null;
        };

        // SSP widget: if the consumer did not resolve an ad during the preload window
        // (i.e. setSspAdUrl was never called), skip this widget and advance normally.
        if (this.mediaType === 'ssp') {
            console.debug('??? XLR.debug >> Media.run() > SSP widget: no ad resolved during preload, skipping');
            this.emitter.emit('end', <IMedia>this);
            return;
        }

        showCurrentMedia();
    }

    setSspAdUrl(url: string, adMediaType: 'image' | 'video', impressionUrls?: string[], errorUrls?: string[]) {
        // Ignore if the media has already been skipped or cancelled before the ad arrived.
        if (this.state !== MediaState.IDLE) {
            console.debug('??? XLR.debug >> Media::setSspAdUrl - ignoring, media is no longer idle', {
                state: this.state,
            });
            return;
        }

        // Remove the placeholder <div> so the correct element type can take its place.
        if (this.html) {
            this.html.remove();
            this.html = null;
        }

        this.url = url;
        this.mediaType = adMediaType;
        this.sspImpressionUrls = impressionUrls;
        this.sspErrorUrls = errorUrls;

        // Re-create the element now that mediaType is known, then prepare and append to region DOM.
        // Visibility and playback are handled by run() when this media's turn comes.
        this.html = createMediaElement(this);
        this.region.prepareMedia(this);
    }

    async stop() {
        if (this.html) {
            // Audio has nothing on screen to hide, so make sure it falls silent too.
            if (this.html instanceof HTMLAudioElement) {
                this.html.pause();
            }

            this.html.style.display = 'none';
            this.html.remove();
        }

        // Release blob URLs for image media to prevent memory leaks on long-running signage
        if (this.mediaType === 'image' && this.url) {
            BlobLoader.release(this.url);
        }
    }

    /**
     * Emits a command from the shell command widget.
     *
     * @param media
     * @private
     */
    private emitCommand(media: IMedia): void {
        if (media.mediaType !== 'shellcommand') {
            return;
        }

        const options = media.options;

        if (options.commandtype === 'storedCommand' && options.commandcode) {
            console.debug('Media::Emitter > Shell Command - Calling commandCodeReceived event');
            this.xlr.emitter.emit(
                'commandCodeReceived',
                options.commandcode
            );
            return;
        }

        let commandString = '';

        if (options.useglobalcommand === '1') {
            commandString = options.globalcommand || '';
        } else {
            // Use platform-specific command when available
            if (this.xlr.config.platform === ConsumerPlatform.CHROMEOS) {
                commandString = options.chromeoscommand || '';
            } else if (this.xlr.config.platform === ConsumerPlatform.ANDROID) {
                commandString = options.androidcommand || '';
            } else if (this.xlr.config.platform === ConsumerPlatform.LINUX) {
                commandString = options.linuxcommand || '';
            } else if (this.xlr.config.platform === ConsumerPlatform.TIZEN) {
                commandString = options.tizencommand || '';
            } else if (this.xlr.config.platform === ConsumerPlatform.WEBOS) {
                commandString = options.weboscommand || '';
            } else if (this.xlr.config.platform === ConsumerPlatform.WINDOWS) {
                commandString = options.windowscommand || '';
            }

            // Fall back to the global command if the platform-specific one
            // is missing, not configured, or not supported yet
            if (!commandString && options.globalcommand) {
                commandString = options.globalcommand;
            }
        }

        if (commandString) {
            console.debug('Media::Emitter > Shell Command - Calling commandStringReceived event');
            this.xlr.emitter.emit(
                'commandStringReceived',
                commandString
            );
            return;
        }
    }
}