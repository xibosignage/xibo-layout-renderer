/*
 * Copyright (C) 2025 Xibo Signage Ltd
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
import { createNanoEvents } from 'nanoevents';
import { nanoid } from "nanoid";

import { ILayout, OptionsType } from '../../Types/Layout';
import { IRegion } from '../../Types/Region';
import { IMedia, MediaState } from '../../Types/Media';
import { IRegionEvents } from "../../Types/Events";
import {
    getMediaId,
    nextId,
    getAllAttributes,
    isHtmlDocumentMedia,
    prepareAudioMedia,
    prepareHtmlMedia,
    prepareImageMedia,
    prepareVideoMedia,
    isMediaActive,
} from '../Generators';
import { Media } from '../Media';
import {
    TransitionElementOptions,
    TransitionNameType,
    compassPoints,
    flyTransitionKeyframes,
    transitionElement,
} from '../Transitions';
import { IXlr } from '../../Types/XLR';
import { elementSummary, mediaSummary, regionSummary } from '../../Lib';

export default class Region implements IRegion {
    // ===== Properties =====
    layout: ILayout;
    xml: Element | null;
    regionId: string;
    options: OptionsType;
    xlr: IXlr;

    // ===== Initial Properties =====
    complete: boolean = false;
    containerName: string = '';
    currMedia: IMedia | undefined = undefined;
    currEl: HTMLElement | null = null;
    currentMedia: number = -1;
    currentMediaIndex: number = -1;
    ended: boolean = false;
    ending: boolean = false;
    html: HTMLDivElement = document.createElement('div');
    id: string = '';
    index: number = -1;
    mediaObjects: IMedia[] = [];
    mediaObjectsActions: IMedia[] = [];
    nxtMedia: IMedia | undefined = undefined;
    nxtEl: HTMLElement | null = null;
    offsetX: number = 0;
    offsetY: number = 0;
    oldMedia: IMedia | undefined = undefined;
    // Media most recently shown by transitionNodes; the one on screen when the region ends
    shownMedia: IMedia | undefined = undefined;
    exitTransitionTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    oneMedia: boolean = false;
    ready: boolean = false;
    sHeight: number = 0;
    sWidth: number = 0;
    totalMediaObjects: number = 0;
    uniqueId: string = nanoid();
    zIndex: number = 0;
    playlistRawMediaObjects: IMedia[] = [];

    emitter = createNanoEvents<IRegionEvents>();

    // ===== Constructor =====
    constructor(
        layout: ILayout,
        xml: Element,
        regionId: string,
        options: OptionsType,
        xlr: IXlr,
    ) {
        this.layout = layout;
        this.xml = xml;
        this.regionId = regionId;
        this.options = options;
        this.xlr = xlr;
        this.ready = false;

        // Initialize other properties from old props
        this.id = regionId;
        this.containerName = `R-${this.id}-${this.uniqueId}`;
        this.html = document.createElement('div');

        this.prepareRegion();
    }

    // ===== Methods =====
    prepareRegion() {
        this.complete = false;
        this.ending = false;
        this.ended = false;
        this.currMedia = undefined;
        this.nxtMedia = undefined;
        this.oldMedia = undefined;
        this.currentMediaIndex = -1;
        this.id = this.regionId;
        this.uniqueId = `${nextId(this.options as OptionsType & IRegion["options"])}`;
        this.containerName = `R-${this.id}-${this.uniqueId}`;
        this.mediaObjects = [];
        this.playlistRawMediaObjects = [];

        this.sWidth = (this.xml) ? Number(this.xml?.getAttribute('width')) * this.layout.scaleFactor : 0;
        this.sHeight = (this.xml) ? Number(this.xml?.getAttribute('height')) * this.layout.scaleFactor : 0;
        this.offsetX = (this.xml) ? Number(this.xml?.getAttribute('left')) * this.layout.scaleFactor : 0;
        this.offsetY = (this.xml) ? Number(this.xml?.getAttribute('top')) * this.layout.scaleFactor : 0;
        this.zIndex = (this.xml) ? Number(this.xml?.getAttribute('zindex')) : 0;

        // Only the region's own <options>: getElementsByTagName('options') also returns
        // each widget's, so one widget's options (e.g. showFullScreen, transIn) became the
        // defaults of every later widget and region.
        const regionOptions = Array.from(this.xml?.children ?? [])
            .filter((child) => child.nodeName === 'options');

        if (regionOptions) {
            for (let _options of Array.from(regionOptions)) {
                // Get options
                const _regionOptions = _options.children;
                for (let regionOption of Array.from(_regionOptions)) {
                    (this.options as Record<string, any>)[regionOption.nodeName.toLowerCase()] = regionOption.textContent;
                }
            }
        }

        const $layout = <HTMLDivElement | null>(document.querySelector(`#${this.layout.containerName}[data-sequence="${this.layout.index}"]`));

        let $region = null;
        if ($layout !== null) {
            $region = $layout.querySelector('#' + this.containerName) as HTMLDivElement;
        }

        if ($region === null) {
            $region = document.createElement('div');
            $region.id = this.containerName;
        }

        /* Scale the Layout Container */
        /* Add region styles */
        $region.style.cssText = `
            width: ${this.sWidth}px;
            height: ${this.sHeight}px;
            position: absolute;
            left: ${this.offsetX}px;
            top: ${this.offsetY}px;
            z-index: ${Math.round(this.zIndex)};
        `;
        $region.className = 'region--item';

        // Set visibility when zIndex = 0 and
        // only when layout has background image
        if (String(this.layout.bgImage).length > 0 && this.zIndex <= 0) {
            $region.style.setProperty('visibility', 'hidden');
        }

        // Save region html
        this.html = $region;

        /* Parse region media objects */
        const regionMediaItems = Array.from(this.xml!.getElementsByTagName('media'));

        ($layout) && $layout.appendChild(this.html);

        Array.from(regionMediaItems).forEach(async (mediaXml, indx) => {
            const fromDt = mediaXml.getAttribute('fromDt') || '';
            const toDt = mediaXml.getAttribute('toDt') || '';

            if (!isMediaActive(fromDt, toDt)) {
                console.debug('??? XLR.debug >> Region::prepareRegion - skipping expired/inactive media', {
                    mediaId: mediaXml.getAttribute('id'),
                    fromDt,
                    toDt,
                });
                return;
            }

            const mediaObj = new Media(
                this,
                mediaXml?.getAttribute('id') || '',
                mediaXml,
                this.options as OptionsType & IRegion["options"],
                this.xlr,
            );

            mediaObj.index = indx;
            this.mediaObjects.push(mediaObj);
        });

        this.playlistRawMediaObjects = [...this.mediaObjects];
        this.mediaObjects = this.applyPlaylistCyclePlayback();
        this.totalMediaObjects = this.mediaObjects.length;

        console.debug('??? XLR.debug >> Region - done looping through media', {
            regionId: this.id,
            mediaObjects: this.mediaObjects.map(mediaSummary),
        });

        // Add media to region for targeted actions
        this.layout.actionController?.actions.forEach((action) => {
            const attributes = getAllAttributes(action.xml);

            // getAllAttributes preserves the XML attribute case. Xibo CMS may export
            // attributes in camelCase (actionType, targetId, widgetId) or lowercase.
            // Read both variants so we work with either XLF format.
            const actionType = (attributes['actionType'] ?? attributes['actiontype'])?.value;
            const targetId   = (attributes['targetId']   ?? attributes['targetid'])?.value;
            const widgetId   = (attributes['widgetId']   ?? attributes['widgetid'])?.value;

            if (attributes['target']?.value === 'region' &&
                actionType === 'navWidget' &&
                targetId == this.id
            ) {
                const drawerMediaItems = Array.from(this.layout.drawer?.getElementsByTagName('media') || []);

                // Resource HTML files (e.g. text/webpage/htmlpackage widgets) are
                // downloaded and saved by the player under the widget's original,
                // CMS-assigned drawer region id - not the region it gets displayed
                // in once navigated to. Pass it through separately so the resource
                // URL matches the file actually on disk.
                const drawerRegionId = this.layout.drawer?.getAttribute('id') || '';

                drawerMediaItems.forEach((drawerMedia) => {
                    if (drawerMedia.getAttribute('id') === widgetId) {
                        // Add drawer media to the region
                        this.mediaObjectsActions.push(new Media(
                            this,
                            drawerMedia.getAttribute('id') || '',
                            drawerMedia as Element,
                            this.options as OptionsType & IRegion['options'],
                            this.xlr,
                            drawerRegionId,
                        ));
                    }
                });
            }
        });

        console.debug('??? XLR.debug >> Region::prepareRegion', {
            regionId: this.id,
            mediaItems: this.mediaObjects.map(mediaSummary),
            totalMediaItems: this.totalMediaObjects,
        });

        // Prepare first media
        if (this.mediaObjects.length > 0) {
            this.prepareFirstMedia();
        }
    };

    prepareMedia(media: IMedia) {
        // SSP widget: signal the consumer to fetch an ad before this media's turn to play.
        // The consumer calls media.setSspAdUrl() to resolve it; if it never arrives,
        // Media.run() skips the widget and advances normally.
        if (media.mediaType === 'ssp') {
            this.xlr.emitter.emit('sspWidgetRequest', media);
            return;
        }

        if (media.mediaType === 'video') {
            prepareVideoMedia(media, this);
        } else if (media.mediaType === 'image' && media.url !== null) {
            prepareImageMedia(media, this);
        } else if (media.mediaType === 'audio' && media.url !== null) {
            prepareAudioMedia(media, this);
        } else if ((isHtmlDocumentMedia(media) || media.mediaType === 'webpage') &&
            media.iframe && media.checkIframeStatus
        ) {
            prepareHtmlMedia(media, this);
        } else if (media.mediaType === 'shellcommand') {
            // Shell command widgets are invisible but must be in the DOM to trigger playback.
            if (media.html) {
                this.html.appendChild(media.html);
            }
        }
    }

    prepareFirstMedia() {
        this.currentMediaIndex = 0;
        this.oldMedia = undefined;
        this.currMedia = this.mediaObjects[this.currentMediaIndex];
        const firstMedia = this.currMedia;

        if (firstMedia) {
            this.prepareMedia(firstMedia);
        }
    }

    prepareNextMedia() {
        let nextMediaIndex = (this.currentMediaIndex + 1) % this.totalMediaObjects;

        // Skip over any media items that are no longer within their active date window
        let skippedCount = 0;
        while (skippedCount < this.totalMediaObjects) {
            const candidate = this.mediaObjects[nextMediaIndex];
            if (isMediaActive(candidate.fromDt, candidate.toDt)) {
                break;
            }
            skippedCount++;
            nextMediaIndex = (nextMediaIndex + 1) % this.totalMediaObjects;
        }

        // Nothing to pre-load when:
        // - every item is expired, OR
        // - the only active item is the one currently playing (skip loop wrapped back to it)
        if (skippedCount >= this.totalMediaObjects || nextMediaIndex === this.currentMediaIndex) {
            console.debug('<><> XLR.debug >> [Region::prepareNextMedia()] - no active next media to preload');
            return;
        }

        const nextMedia = this.mediaObjects[nextMediaIndex];

        console.debug('<><> XLR.debug >> [Media] - [Region::prepareNextMedia()] - Preparing next media', {
            currentMediaIndex: this.currentMediaIndex,
            nextMediaIndex,
            nextMediaId: nextMedia.mediaId,
        })
        this.prepareMedia(nextMedia);
    }

    prepareMediaObjects() {
        this.currentMediaIndex = (this.currentMediaIndex + 1) % this.mediaObjects.length;
        let nextMediaIndex;

        if (this.mediaObjects.length > 0) {

            this.currMedia = this.mediaObjects[this.currentMediaIndex];
            nextMediaIndex = (this.currentMediaIndex + 1) % this.totalMediaObjects;

            if (Boolean(this.mediaObjects[nextMediaIndex])) {
                this.nxtMedia = (this.currentMediaIndex === nextMediaIndex)
                    ? { ...this.mediaObjects[nextMediaIndex] }
                    : this.mediaObjects[nextMediaIndex];
            }

            console.debug('<> XLR.debug prepareMediaObjects::oldMedia', {
                regionId: this.id,
                oldMedia: this.oldMedia?.containerName,
            });
        }
    }

    finished(skipExitTransition = false) {
        console.debug('<> XLR.debug Region::finished called . . . ', {
            regionId: this.id,
        });

        // Mark as complete
        this.complete = true;
        this.layout.regions[this.index] = this;
        this.layout.regionExpired(skipExitTransition);
    }

    /**
     * Show Full Screen media covers the whole layout, so its region is drawn above every
     * other region while that media shows, then put back on its own layer for the next one.
     * Each region is its own stacking context, so nothing inside it can be raised instead.
     */
    setFullScreen(isFullScreen: boolean) {
        if (!this.html?.style) {
            return;
        }

        const zIndex = isFullScreen
            ? Math.max(this.zIndex, ...this.layout.regions.map((region) => region.zIndex)) + 1
            : this.zIndex;

        this.html.style.setProperty('z-index', String(Math.round(zIndex)));
    }

    run() {
        console.debug('??? XLR.debug >> Region Called Region::run > ', this.id);

        // Reset region states
        this.reset();

        // All media were filtered out (all expired/inactive before this run started)
        if (this.mediaObjects.length === 0) {
            console.debug('??? XLR.debug >> Region::run - no active media, finishing region', this.id);
            this.finished();
            return;
        }

        console.debug('??? XLR.debug >> Region Called Region::run - after reset > ', {
            regionId: this.id,
            currMedia: this.currMedia?.containerName,
            oldMedia: this.oldMedia?.containerName,
        });

        if (this.currMedia) {
            this.transitionNodes(this.oldMedia, this.currMedia);
        }
    }

    /**
     * Resolve the out transition of a media item from its options.
     */
    getTransOut(media: IMedia | undefined) {
        let transOutDuration = 1;
        let transOutDirection: compassPoints = 'E';

        if (media && Boolean(media.options['transoutduration'])) {
            transOutDuration = Number(media.options.transoutduration);
        }

        if (media && Boolean(media.options['transoutdirection'])) {
            transOutDirection = media.options.transoutdirection;
        }

        let defaultTransOutOptions: TransitionElementOptions = { duration: transOutDuration };
        let transOut = transitionElement('defaultOut', { duration: defaultTransOutOptions.duration });

        let transOutName: TransitionNameType | string = '';
        if (media && Boolean(media.options['transout'])) {
            transOutName = media.options['transout'];

            if (transOutName === 'fly') {
                transOutName = `${transOutName}Out`;
                defaultTransOutOptions.keyframes = flyTransitionKeyframes({
                    trans: 'out',
                    direction: transOutDirection,
                    height: media.divHeight,
                    width: media.divWidth,
                });
            }

            transOut = transitionElement(transOutName as TransitionNameType, defaultTransOutOptions);
        }

        return { transOut, transOutName, transOutDuration, transOutDirection };
    }

    transitionNodes(oldMedia: IMedia | undefined, newMedia: IMedia | undefined) {
        if (newMedia) {
            const { transOut, transOutName, transOutDuration, transOutDirection } = this.getTransOut(oldMedia);

            console.debug('??? XLR.debug >> Region > transitionNodes - transOut options', {
                transOutName,
                transOut,
                transOutDuration,
                transOutDirection,
                totalMediaObjects: this.totalMediaObjects,
            });

            const hideOldMedia = () => {
                // Hide oldMedia
                if (oldMedia) {
                    const $layout = document.querySelector(`#${this.layout.containerName}[data-sequence="${this.layout.index}"]`) as HTMLDivElement | null;
                    if (!$layout) return;
                    const $region = $layout.querySelector('#' + this.containerName);
                    const $oldMedia = ($region)
                      ? $region.querySelector('.' + getMediaId(oldMedia)) as HTMLElement
                      : null;

                    if ($oldMedia) {
                        const removeOldMedia = () => {
                            console.debug('??? XLR.debug >> Region transitionNodes - removeOldMedia fn', {
                                oldMedia: elementSummary($oldMedia),
                            })
                            $oldMedia.style.setProperty('visibility', 'hidden');
                            $oldMedia.style.setProperty('z-index', '-999');
                            $oldMedia.style.setProperty('opacity', '0');

                            let $videoWrapper: HTMLElement | null = null;
                            if (oldMedia.mediaType === 'video') {
                                // video.js moves the media's class onto the wrapper it builds around the
                                // <video>, so the element found above is usually the wrapper itself.
                                // Missing it skipped stop(true) below, and a player held for this
                                // transition was never disposed: it stayed registered in video.js, with
                                // its <video> and source, for every playlist cycle.
                                if ($oldMedia.classList.contains('video-js')) {
                                    $videoWrapper = $oldMedia;
                                } else if ($oldMedia.parentElement?.classList.contains('video-js')) {
                                    $videoWrapper = $oldMedia.parentElement;
                                }

                                if ($videoWrapper !== null) {
                                    $videoWrapper.style.setProperty('visibility', 'hidden');
                                    $videoWrapper.style.setProperty('z-index', '-999');
                                    $videoWrapper.style.setProperty('opacity', '0');

                                    if (oldMedia.videoHandler) {
                                        oldMedia.videoHandler.stop(true);
                                    }
                                }
                            }

                            setTimeout(() => {
                                console.debug('??? XLR.debug >> Region transitionNodes - removeOldMedia setTimeout');
                                // Remove entirely the element with a delay
                                if ($videoWrapper) {
                                    $videoWrapper.remove();
                                }
                                $oldMedia.remove();
                            }, 1000);
                        };

                        let oldMediaAnimate: any;
                        if (Boolean(oldMedia.options['transout'])) {
                            oldMediaAnimate = $oldMedia.animate(transOut.keyframes, transOut.timing);
                        }

                        if (Boolean(oldMedia.options['transout']) && this.totalMediaObjects > 1) {
                            if (transOutName === 'flyOut') {
                                // Reset last item to original position and state
                                oldMediaAnimate ? oldMediaAnimate.finished
                                    .then(() => {
                                        oldMediaAnimate?.effect?.updateTiming({ fill: 'none' });
                                        removeOldMedia();
                                    }) : undefined;
                            } else {
                                console.debug('??? XLR.debug >> Region transitionNode - hideOldMedia setTimeout', {
                                    transOutDuration,
                                });
                                setTimeout(() => {
                                    console.debug('??? XLR.debug >> Region transitionNode - hideOldMedia execute setTimeout', {
                                        transOutDuration,
                                        oldMedia: mediaSummary(oldMedia),
                                        oldMediaEl: elementSummary($oldMedia),
                                    });
                                    removeOldMedia();
                                }, transOutDuration);
                            }
                        } else {
                            console.debug('??? XLR.debug >> Region transitionNode - hideOldMedia' +
                                'no transout and only 1 media');
                            removeOldMedia();
                        }
                    }
                }
            };

            if (oldMedia) {
                // Skip hiding old media when it is the same object as new media
                // (single-media loop): removing it would also remove the element
                // that is about to be shown, leaving the region blank.
                if (oldMedia !== newMedia) {
                    hideOldMedia();
                }
                this.shownMedia = newMedia;
                newMedia.run();
            } else {
                this.shownMedia = newMedia;
                newMedia.run();
            }
        }
    };

    /**
     * Filters mediaObjects down to one active item per playlist cycle group.
     * Non-cycle items pass through unchanged. Groups are ordered by displayOrder
     * so the sequence is consistent regardless of XLF element order.
     */
    private applyPlaylistCyclePlayback(): IMedia[] {
        // Group all cycle items by parentWidgetId and sort each group by displayOrder
        const cycleGroups = new Map<string, IMedia[]>();
        for (const media of this.playlistRawMediaObjects) {
            if (media.playlistCyclePlayback && media.playlistParentWidgetId) {
                if (!cycleGroups.has(media.playlistParentWidgetId)) {
                    cycleGroups.set(media.playlistParentWidgetId, []);
                }
                cycleGroups.get(media.playlistParentWidgetId)!.push(media);
            }
        }

        // No cycle groups, return the full list unchanged
        if (cycleGroups.size === 0) return this.playlistRawMediaObjects;

        for (const group of cycleGroups.values()) {
            group.sort((a, b) => a.playlistDisplayOrder - b.playlistDisplayOrder);
        }

        // Build the filtered list. Each cycle group occupies exactly one slot,
        // filled by the item at the current sequence index.
        const placed = new Set<string>();
        const result: IMedia[] = [];
        for (const media of this.playlistRawMediaObjects) {
            // Non-cycle items go straight through
            if (!media.playlistCyclePlayback || !media.playlistParentWidgetId) {
                result.push(media);
                continue;
            }
            // Each group gets one slot. Subsequent items from the same group are skipped.
            if (placed.has(media.playlistParentWidgetId)) continue;
            placed.add(media.playlistParentWidgetId);

            const group = cycleGroups.get(media.playlistParentWidgetId)!;
            const stateKey = `${this.id}:${media.playlistParentWidgetId}`;
            // Guard against a stale index if the group shrank since last play
            const sequence = Math.min(
                this.xlr.playlistCycleGroupSequence.get(stateKey) ?? 0,
                group.length - 1,
            );
            this.xlr.playlistCycleGroupSequence.set(stateKey, sequence);
            result.push(group[sequence]);
        }
        return result;
    }

    playNextMedia() {
        console.debug('??? XLR.debug Region playing next media', {
            regionId: this.id,
            currentMediaIndex: this.currentMediaIndex,
            mediaItemsLn: this.mediaObjects.length,
            oldMedia: this.oldMedia?.containerName,
            currMedia: this.currMedia?.containerName,
            nxtMedia: this.nxtMedia?.containerName,
        })

        /* The current media has finished running */
        // Also stop while the region plays its exit transition
        if (this.ended || this.ending) {
            console.debug('??? XLR.debug >> Region - playNextMedia - region ended', {
                ended: this.ended,
            });
            return;
        }

        // Snapshot the index of the media that just ended so we can detect
        // cycle completion after the skip loop runs.
        const origIndex = this.currentMediaIndex;

        // When the region has completed and when currentMedia is html
        // and there is only one media object, preserve the currentMedia state.
        // Guard is limited to single-media regions so navWidget injections
        // (which splice a second media in) are not blocked.
        if (this.complete &&
            this.currMedia && isHtmlDocumentMedia(this.currMedia) &&
            this.totalMediaObjects === 1
        ) {
            return;
        }

        // When the region has completed and mediaObjects.length = 1
        // and render is not html, preserve the current media state without
        // calling transitionNodes (which would remove the media from DOM for 1s).
        // Do NOT restart the media timer here — the layout will end naturally when
        // regionExpired() detects all regions complete on the next cycle.
        if (this.complete && this.mediaObjects.length === 1 &&
            this.currMedia?.render !== 'html' &&
            (this.currMedia?.mediaType === 'image' ||
                this.currMedia?.mediaType === 'video')
        ) {
            return;
        }

        if (this.currMedia) {
            this.oldMedia = this.currMedia;
        } else {
            this.oldMedia = undefined;
        }

        this.currentMediaIndex = (origIndex + 1) % this.totalMediaObjects;
        this.currMedia = this.mediaObjects[this.currentMediaIndex];

        // Skip media items that are no longer within their active date window
        let skippedCount = 0;
        while (this.currMedia && !isMediaActive(this.currMedia.fromDt, this.currMedia.toDt)) {
            skippedCount++;
            if (skippedCount >= this.totalMediaObjects) {
                // Every item in the playlist has expired; finish this region
                console.debug('??? XLR.debug >> Region::playNextMedia - all media expired, finishing region', this.id);
                this.finished();
                return;
            }
            this.currentMediaIndex = (this.currentMediaIndex + 1) % this.totalMediaObjects;
            this.currMedia = this.mediaObjects[this.currentMediaIndex];
        }

        this.nxtMedia = this.mediaObjects[
            (this.currentMediaIndex + 1) % this.totalMediaObjects
        ];

        // A full playlist cycle has been traversed when the total advancement
        // (the initial +1 step plus any skips over expired items) reaches or
        // crosses the end of the array.
        const crossedEnd = (origIndex + 1 + skippedCount) >= this.totalMediaObjects;

        // Re-enable shell command widgets at the end of each full cycle so they
        // execute again on the next pass.
        if (crossedEnd && this.mediaObjects.length > 1) {
            this.mediaObjects.forEach((media: IMedia): void => {
                if (media.mediaType === 'shellcommand') {
                    // reset per-playlist-cycle execution state
                    (media as any).hasCommandExecuted = false;
                }
            });
        }

        // Remove single-play media injected via navWidget actions at the end of each cycle
        if (crossedEnd && this.mediaObjects.some((m) => m.singlePlay)) {
            this.mediaObjects = this.mediaObjects.filter((m) => !m.singlePlay);
            this.totalMediaObjects = this.mediaObjects.length;

            if (this.totalMediaObjects === 0) {
                this.finished();
                return;
            }

            const newIndex = this.mediaObjects.findIndex((m) => m === this.currMedia);
            this.currentMediaIndex = newIndex >= 0 ? newIndex : 0;
            this.currMedia = this.mediaObjects[this.currentMediaIndex];
            this.nxtMedia = this.mediaObjects[(this.currentMediaIndex + 1) % this.totalMediaObjects];
        }

        // Advance playlist cycle groups at the end of each full region pass, before the
        // next transition fires, so the correct item is always queued up.
        if (crossedEnd && this.playlistRawMediaObjects.some((m) => m.playlistCyclePlayback)) {
            // Collect all cycle groups, sorted by displayOrder within each group
            const cycleGroups = new Map<string, IMedia[]>();
            for (const media of this.playlistRawMediaObjects) {
                if (media.playlistCyclePlayback && media.playlistParentWidgetId) {
                    if (!cycleGroups.has(media.playlistParentWidgetId)) {
                        cycleGroups.set(media.playlistParentWidgetId, []);
                    }
                    cycleGroups.get(media.playlistParentWidgetId)!.push(media);
                }
            }
            for (const group of cycleGroups.values()) {
                group.sort((a, b) => a.playlistDisplayOrder - b.playlistDisplayOrder);
            }

            for (const [groupKey, group] of cycleGroups) {
                const stateKey = `${this.id}:${groupKey}`;
                const sequence = this.xlr.playlistCycleGroupSequence.get(stateKey) ?? 0;
                const currentItem = group[sequence];
                const plays = (this.xlr.playlistCycleGroupPlays.get(stateKey) ?? 0) + 1;

                if (plays >= currentItem.playlistPlayCount) {
                    // playCount reached, move to next item. Random if isRandom, sequential otherwise.
                    let nextSequence: number;
                    if (currentItem.playlistIsRandom && group.length > 1) {
                        // Pick a random index, excluding the current one to avoid repeating
                        do {
                            nextSequence = Math.floor(Math.random() * group.length);
                        } while (nextSequence === sequence);
                    } else {
                        nextSequence = (sequence + 1) % group.length;
                    }
                    this.xlr.playlistCycleGroupSequence.set(stateKey, nextSequence);
                    this.xlr.playlistCycleGroupPlays.set(stateKey, 0);
                    console.info(`[XLR] Playlist cycle group ${groupKey}: advancing to item index ${nextSequence}`);
                } else {
                    // playCount not yet reached, keep showing the same item next pass
                    this.xlr.playlistCycleGroupPlays.set(stateKey, plays);
                }
            }

            // Rebuild the filtered list with the updated sequence positions
            this.mediaObjects = this.applyPlaylistCyclePlayback();
            this.totalMediaObjects = this.mediaObjects.length;
            this.currentMediaIndex = 0;
            this.currMedia = this.mediaObjects[0];
            this.nxtMedia = this.mediaObjects[this.totalMediaObjects > 1 ? 1 : 0];
        }

        console.debug('??? XLR.debug >> End Region::playNextMedia > execute transitionNodes', {
            regionId: this.id,
            currentMediaIndex: this.currentMediaIndex,
            mediaItemsLn: this.mediaObjects.length,
            oldMedia: this.oldMedia?.containerName,
            currMedia: this.currMedia?.containerName,
            nxtMedia: this.nxtMedia?.containerName,
        })

        if (!this.layout.isOverlay && crossedEnd) {
            this.finished();

            // The layout ends once the exit transitions finish; don't show the next media
            if (this.layout.allEnded || this.ending) {
                console.debug('??? XLR.debug >> Region - playNextMedia - layout all ended');
                return;
            }

            // Freeze single-media HTML at its last state while waiting for other
            // regions to complete. The guard at the top only catches the second
            // call; this one catches the first completion when complete was just
            // set by finished() above.
            if (this.currMedia && isHtmlDocumentMedia(this.currMedia) &&
                this.totalMediaObjects === 1 && this.oldMedia === this.currMedia
            ) {
                return;
            }

            // Same for a single image/video: hold it rather than replaying it.
            // A looping video keeps looping in video.js until the layout ends.
            // Replaying a video here restarted the player that the media timer
            // was about to dispose, blanking the region.
            if (this.isFrozenOn(this.currMedia)) {
                return;
            }
        }

        this.transitionNodes(this.oldMedia, this.currMedia);
    };

    /**
     * Is this region holding the given image/video until the layout ends?
     * True once a single-item region has completed. A non-looping video stays
     * on its last frame, a looping one keeps looping.
     */
    isFrozenOn(media: IMedia | undefined): boolean {
        return media !== undefined &&
            this.complete &&
            this.totalMediaObjects === 1 &&
            this.currMedia === media &&
            (media.mediaType === 'image' || media.mediaType === 'video');
    }

    /**
     * Will this region animate the given media out when it ends? transitionNodes
     * only runs the out transition when there is another media item to show.
     */
    willTransitionOut(media: IMedia | undefined): boolean {
        return media !== undefined &&
            Boolean(media.options['transout']) &&
            this.totalMediaObjects > 1;
    }

    playPreviousMedia() {
        if (this.currentMediaIndex <= 0 || this.ended || this.ending) {
            return;
        }

        const interruptedMedia = this.currMedia;

        this.oldMedia = this.currMedia;
        this.currentMediaIndex -= 1;
        this.currMedia = this.mediaObjects[this.currentMediaIndex];
        this.nxtMedia = this.mediaObjects[(this.currentMediaIndex + 1) % this.totalMediaObjects];
        this.complete = false;

        // Cancel the interrupted media after advancing currMedia, using the same
        // pattern as gotoMediaInRegion — emitting after the update ensures the
        // handler's (media === currMedia) guard correctly skips playNextMedia.
        if (interruptedMedia?.state === MediaState.PLAYING) {
            interruptedMedia.emitter.emit('cancelled', interruptedMedia);
        }

        console.debug('region::playPreviousMedia', regionSummary(this));
        this.transitionNodes(this.oldMedia, this.currMedia);
    };

    end(skipExitTransition = false, handOff = false) {
        // Already playing its exit transition: a forced end cuts it short
        if (this.exitTransitionTimer !== undefined) {
            if (skipExitTransition) {
                clearTimeout(this.exitTransitionTimer);
                this.exitTransitionTimer = undefined;
                this.exitTransitionComplete();
            }
            return;
        }

        this.ending = true;
        /* The Layout has finished running */
        /* Do any region exit transition then clean up */
        this.layout.regions[this.index] = this;
        console.debug('Calling Region::end ', regionSummary(this));
        this.exitTransition(skipExitTransition, handOff);
    };

    exitTransition(skipExitTransition = false, handOff = false) {
        // Play the out transition of the media on screen, as it would when moving
        // to the next media. Forced ends (schedule change, navigation, interrupt)
        // skip it as their callers expect the layout to end straight away.
        const media = this.shownMedia;
        const $media = media
            ? this.html.querySelector('.' + getMediaId(media)) as HTMLElement | null
            : null;

        if (skipExitTransition || !media || !Boolean(media.options['transout']) || !$media) {
            console.debug('Called Region::exitTransition - no transition', this.id);
            this.exitTransitionComplete();
            return;
        }

        const { transOut, transOutName, transOutDuration } = this.getTransOut(media);
        console.debug('Called Region::exitTransition ', this.id, {
            transOutName,
            transOutDuration,
            media: mediaSummary(media),
        });

        const animation = $media.animate(transOut.keyframes, transOut.timing);

        // Handing off to the next copy of this layout: it starts now and keeps this
        // layout on screen until the transition finishes, so the region is done
        if (handOff) {
            this.layout.exitHoldMs = Math.max(this.layout.exitHoldMs, transOutDuration);
            this.exitTransitionComplete();
            return;
        }

        this.exitTransitionTimer = setTimeout(() => {
            this.exitTransitionTimer = undefined;
            // Leave the media hidden rather than held by the animation, so it shows
            // normally if this layout plays again
            animation.effect?.updateTiming({ fill: 'none' });
            $media.style.setProperty('visibility', 'hidden');
            $media.style.setProperty('opacity', '0');
            this.exitTransitionComplete();
        }, transOutDuration);
    }

    exitTransitionComplete() {
        console.debug('Called Region::exitTransitionComplete ', this.id);
        this.ended = true;
        this.layout.regions[this.index] = this;
        this.layout.regionEnded();
    }

    reset() {
        if (this.exitTransitionTimer !== undefined) {
            clearTimeout(this.exitTransitionTimer);
            this.exitTransitionTimer = undefined;
        }
        this.ended = false;
        this.complete = false;
        this.ending = false;
        console.debug('Resetting region states', regionSummary(this));
    }

    on<E extends keyof IRegionEvents>(event: E, callback: IRegionEvents[E]) {
        return this.emitter.on(event, callback);
    }
}