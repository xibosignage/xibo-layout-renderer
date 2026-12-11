/*
 * Test environment shims for jsdom.
 */
import { vi } from 'vitest';

// jsdom can't decode media, so canPlayType always says no. VideoMedia skips any
// video the browser can't play, so report every type as playable.
HTMLMediaElement.prototype.canPlayType = () => 'maybe';

// jsdom has no Web Animations API
if (!(Element.prototype as any).animate) {
    (Element.prototype as any).animate = function () {
        return { finished: Promise.resolve(), effect: { updateTiming: () => {} }, cancel: () => {} };
    };
}

// Keep the renderer's debug logging out of the test output
vi.spyOn(console, 'debug').mockImplementation(() => {});
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'info').mockImplementation(() => {});
