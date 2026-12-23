/** A subtitle delay as shown: "+0.3 s" is later than written, "−1.5 s" earlier. */
export function formatSubtitleDelay(delayMs: number): string {
    const sign = delayMs > 0 ? "+" : delayMs < 0 ? "−" : "";
    return `${sign}${Math.abs(delayMs) / 1000} s`;
}
