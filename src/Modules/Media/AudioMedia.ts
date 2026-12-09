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
import { IMedia } from '../../Types/Media';
import { capitalizeStr, playOrPlayMuted } from '../Generators';

import './media.css';

/**
 * How long a blocked Audio widget at natural length (duration 0) runs when the
 * audio file's length is not known (it never loaded its metadata).
 */
export const BLOCKED_AUDIO_FALLBACK_DURATION_S = 10;

/** The audio file's length in seconds when known, else the fallback */
function blockedAudioDuration($audioMedia: HTMLAudioElement) {
    const duration = $audioMedia.duration;
    return Number.isFinite(duration) && duration > 0
        ? duration
        : BLOCKED_AUDIO_FALLBACK_DURATION_S;
}

/**
 * @param onBlocked called when the browser refuses to play the audio at all,
 * with how long the widget should run in seconds (read again as it runs, as
 * the file's length may only become known later)
 */
export function AudioMedia(media: IMedia, onBlocked?: (durationS: () => number) => void) {
    const audioMediaObject = {
        init() {
            const $audioMedia = media.html as HTMLAudioElement;

            if ($audioMedia) {
                $audioMedia.onloadstart = () => {
                    console.debug(`${capitalizeStr(media.mediaType)} for media > ${media.id} has started loading data . . .`);
                };
                $audioMedia.onloadeddata = () => {
                    if ($audioMedia.readyState >= 2) {
                        console.debug(`${capitalizeStr(media.mediaType)} data for media > ${media.id} has been fully loaded . . .`);
                    }
                };
                $audioMedia.oncanplay = () => {
                    console.debug(`${capitalizeStr(media.mediaType)} for media > ${media.id} can be played . . .`);
                };
                $audioMedia.onplaying = () => {
                    console.debug(`${capitalizeStr(media.mediaType)} for media > ${media.id} is now playing . . .`);
                };

                // Muted, the audio still runs for its duration, so the widget
                // and the layout keep their timing
                let mutedByUs = false;
                const muteAudio = () => {
                    if ($audioMedia.muted) return false;
                    $audioMedia.muted = true;
                    mutedByUs = true;
                    return true;
                };

                playOrPlayMuted(() => $audioMedia.play(), muteAudio, media)
                    .then(() => {
                        console.debug('autoplay started . . .');
                    })
                    .catch((error) => {
                        if ((error as Error)?.name !== 'NotAllowedError') {
                            console.warn(`XLR >> AudioMedia: media ${media.id} could not play`, error);
                            return;
                        }

                        // Chrome refuses audio before a user gesture even when muted.
                        // Nothing plays, so unmute it again for the next time it plays,
                        // and let the widget run its length silently so the region moves on.
                        console.warn(`XLR >> AudioMedia: the browser blocked media ${media.id}, it will not play`);
                        if (mutedByUs) {
                            $audioMedia.muted = false;
                        }
                        onBlocked?.(() => blockedAudioDuration($audioMedia));
                    });
                if (media.duration === 0) {
                    $audioMedia.ondurationchange = () => {
                        console.debug('Showing Media ' + media.id + ' for ' + $audioMedia.duration + 's of Region ' + media.region.regionId);
                    };
                    $audioMedia.onended = () => {
                        console.debug(`${capitalizeStr(media.mediaType)} for media > ${media.id} has ended playing . . .`);
                        media.emitter?.emit('end', media);
                    };
                }
            }
        },
    };

    return audioMediaObject;
}
