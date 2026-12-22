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
import { DefaultEvents, Emitter, Unsubscribe } from 'nanoevents';
import {ILayout, initialLayout} from '../Layout';
import {IMedia} from '../Media';
import {IRegionEvents} from "../Events";
import {IXlr} from "../XLR";


export interface IRegion {
    complete: boolean;
    containerName: string;
    currMedia: IMedia | undefined;
    currEl: HTMLElement | null;
    currentMedia: number;
    currentMediaIndex: number;
    emitter?: Emitter<DefaultEvents>;

    end(skipExitTransition?: boolean, handOff?: boolean): void;

    ended: boolean;
    ending: boolean;

    exitTransition(skipExitTransition?: boolean, handOff?: boolean): void;

    exitTransitionComplete(): void;

    finished(skipExitTransition?: boolean): void;

    html: HTMLDivElement;
    id: string;
    index: number;
    layout: ILayout;
    mediaObjects: IMedia[];
    mediaObjectsActions: IMedia[];
    nxtMedia: IMedia | undefined;
    nxtEl: HTMLElement | null;
    offsetX: number;
    offsetY: number;
    oldMedia: IMedia | undefined;

    on<E extends keyof IRegionEvents>(event: E, callback: IRegionEvents[E]): Unsubscribe;

    oneMedia: boolean;
    options: {
        [k: string]: any;
    };

    isFrozenOn(media: IMedia | undefined): boolean;

    willTransitionOut(media: IMedia | undefined): boolean;

    playNextMedia(): void;

    playPreviousMedia(): void;

    prepareMedia(media: IMedia): void;

    prepareMediaObjects(): void;

    prepareRegion(): void;

    ready: boolean;
    regionId: string;

    reset(): void;

    run(): void;
    setFullScreen(isFullScreen: boolean): void;

    sHeight: number;
    sWidth: number;
    totalMediaObjects: number;

    transitionNodes(oldMedia: IMedia | undefined, newMedia: IMedia | undefined): void;

    uniqueId: string;
    xml: null | Element;
    zIndex: number;
    prepareNextMedia(): void;
    xlr: IXlr;
    playlistRawMediaObjects: IMedia[];
}

export const initialRegion: IRegion = {
    complete: false,
    containerName: '',
    currMedia: undefined,
    currEl: null,
    currentMedia: -1,
    currentMediaIndex: 0,
    end() {
    },
    ended: false,
    ending: false,
    exitTransition() {
    },
    exitTransitionComplete() {
    },
    finished() {
    },
    html: <HTMLDivElement>{},
    id: '',
    index: -1,
    layout: initialLayout,
    mediaObjects: [],
    mediaObjectsActions: [],
    nxtMedia: undefined,
    nxtEl: null,
    offsetX: 0,
    offsetY: 0,
    oldMedia: undefined,
    on<E extends keyof IRegionEvents>(event: E, callback: IRegionEvents[E]): Unsubscribe {
        return <Unsubscribe>{};
    },
    oneMedia: false,
    options: {},
    isFrozenOn(_media: IMedia | undefined) {
        return false;
    },
    willTransitionOut(_media: IMedia | undefined) {
        return false;
    },
    playNextMedia() {
    },
    playPreviousMedia() {
    },
    prepareMedia(_media: IMedia) {
    },
    prepareMediaObjects() {
    },
    prepareRegion() {
    },
    ready: false,
    regionId: '',
    reset() {
    },
    run() {
    },
    setFullScreen() {
    },
    sHeight: 0,
    sWidth: 0,
    totalMediaObjects: 0,
    transitionNodes() {
    },
    uniqueId: '',
    xml: null,
    zIndex: 0,
    prepareNextMedia() {
    },
    xlr: <IXlr>{},
    playlistRawMediaObjects: [],
};
