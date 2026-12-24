/** Splits the fonts the backend sends: each one comes after its length, a 32-bit little-endian number. */
export function unpackFonts(packed: ArrayBuffer): Uint8Array[] {
    const view = new DataView(packed);
    const fonts: Uint8Array[] = [];
    let position = 0;
    while (position < packed.byteLength) {
        const length = view.getUint32(position, true);
        position += 4;
        fonts.push(new Uint8Array(packed, position, length).slice());
        position += length;
    }
    return fonts;
}
