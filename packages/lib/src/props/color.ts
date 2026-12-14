import { Color } from 'playcanvas';

/**
 * Full CSS Color Level 4 named colors + `transparent`, stored as packed
 * unsigned 32-bit `0xRRGGBBAA` integers for zero-allocation lookup.
 */
const CSS_NAMED_COLORS: ReadonlyMap<string, number> = new Map<string, number>([
    ['transparent', 0x00000000],
    ['aliceblue', 0xf0f8ffff],
    ['antiquewhite', 0xfaebd7ff],
    ['aqua', 0x00ffffff],
    ['aquamarine', 0x7fffd4ff],
    ['azure', 0xf0ffffff],
    ['beige', 0xf5f5dcff],
    ['bisque', 0xffe4c4ff],
    ['black', 0x000000ff],
    ['blanchedalmond', 0xffebcdff],
    ['blue', 0x0000ffff],
    ['blueviolet', 0x8a2be2ff],
    ['brown', 0xa52a2aff],
    ['burlywood', 0xdeb887ff],
    ['cadetblue', 0x5f9ea0ff],
    ['chartreuse', 0x7fff00ff],
    ['chocolate', 0xd2691eff],
    ['coral', 0xff7f50ff],
    ['cornflowerblue', 0x6495edff],
    ['cornsilk', 0xfff8dcff],
    ['crimson', 0xdc143cff],
    ['cyan', 0x00ffffff],
    ['darkblue', 0x00008bff],
    ['darkcyan', 0x008b8bff],
    ['darkgoldenrod', 0xb8860bff],
    ['darkgray', 0xa9a9a9ff],
    ['darkgreen', 0x006400ff],
    ['darkgrey', 0xa9a9a9ff],
    ['darkkhaki', 0xbdb76bff],
    ['darkmagenta', 0x8b008bff],
    ['darkolivegreen', 0x556b2fff],
    ['darkorange', 0xff8c00ff],
    ['darkorchid', 0x9932ccff],
    ['darkred', 0x8b0000ff],
    ['darksalmon', 0xe9967aff],
    ['darkseagreen', 0x8fbc8fff],
    ['darkslateblue', 0x483d8bff],
    ['darkslategray', 0x2f4f4fff],
    ['darkslategrey', 0x2f4f4fff],
    ['darkturquoise', 0x00ced1ff],
    ['darkviolet', 0x9400d3ff],
    ['deeppink', 0xff1493ff],
    ['deepskyblue', 0x00bfffff],
    ['dimgray', 0x696969ff],
    ['dimgrey', 0x696969ff],
    ['dodgerblue', 0x1e90ffff],
    ['firebrick', 0xb22222ff],
    ['floralwhite', 0xfffaf0ff],
    ['forestgreen', 0x228b22ff],
    ['fuchsia', 0xff00ffff],
    ['gainsboro', 0xdcdcdcff],
    ['ghostwhite', 0xf8f8ffff],
    ['gold', 0xffd700ff],
    ['goldenrod', 0xdaa520ff],
    ['gray', 0x808080ff],
    ['green', 0x008000ff],
    ['greenyellow', 0xadff2fff],
    ['grey', 0x808080ff],
    ['honeydew', 0xf0fff0ff],
    ['hotpink', 0xff69b4ff],
    ['indianred', 0xcd5c5cff],
    ['indigo', 0x4b0082ff],
    ['ivory', 0xfffff0ff],
    ['khaki', 0xf0e68cff],
    ['lavender', 0xe6e6faff],
    ['lavenderblush', 0xfff0f5ff],
    ['lawngreen', 0x7cfc00ff],
    ['lemonchiffon', 0xfffacdff],
    ['lightblue', 0xadd8e6ff],
    ['lightcoral', 0xf08080ff],
    ['lightcyan', 0xe0ffffff],
    ['lightgoldenrodyellow', 0xfafad2ff],
    ['lightgray', 0xd3d3d3ff],
    ['lightgreen', 0x90ee90ff],
    ['lightgrey', 0xd3d3d3ff],
    ['lightpink', 0xffb6c1ff],
    ['lightsalmon', 0xffa07aff],
    ['lightseagreen', 0x20b2aaff],
    ['lightskyblue', 0x87cefaff],
    ['lightslategray', 0x778899ff],
    ['lightslategrey', 0x778899ff],
    ['lightsteelblue', 0xb0c4deff],
    ['lightyellow', 0xffffe0ff],
    ['lime', 0x00ff00ff],
    ['limegreen', 0x32cd32ff],
    ['linen', 0xfaf0e6ff],
    ['magenta', 0xff00ffff],
    ['maroon', 0x800000ff],
    ['mediumaquamarine', 0x66cdaaff],
    ['mediumblue', 0x0000cdff],
    ['mediumorchid', 0xba55d3ff],
    ['mediumpurple', 0x9370dbff],
    ['mediumseagreen', 0x3cb371ff],
    ['mediumslateblue', 0x7b68eeff],
    ['mediumspringgreen', 0x00fa9aff],
    ['mediumturquoise', 0x48d1ccff],
    ['mediumvioletred', 0xc71585ff],
    ['midnightblue', 0x191970ff],
    ['mintcream', 0xf5fffaff],
    ['mistyrose', 0xffe4e1ff],
    ['moccasin', 0xffe4b5ff],
    ['navajowhite', 0xffdeadff],
    ['navy', 0x000080ff],
    ['oldlace', 0xfdf5e6ff],
    ['olive', 0x808000ff],
    ['olivedrab', 0x6b8e23ff],
    ['orange', 0xffa500ff],
    ['orangered', 0xff4500ff],
    ['orchid', 0xda70d6ff],
    ['palegoldenrod', 0xeee8aaff],
    ['palegreen', 0x98fb98ff],
    ['paleturquoise', 0xafeeeeff],
    ['palevioletred', 0xdb7093ff],
    ['papayawhip', 0xffefd5ff],
    ['peachpuff', 0xffdab9ff],
    ['peru', 0xcd853fff],
    ['pink', 0xffc0cbff],
    ['plum', 0xdda0ddff],
    ['powderblue', 0xb0e0e6ff],
    ['purple', 0x800080ff],
    ['rebeccapurple', 0x663399ff],
    ['red', 0xff0000ff],
    ['rosybrown', 0xbc8f8fff],
    ['royalblue', 0x4169e1ff],
    ['saddlebrown', 0x8b4513ff],
    ['salmon', 0xfa8072ff],
    ['sandybrown', 0xf4a460ff],
    ['seagreen', 0x2e8b57ff],
    ['seashell', 0xfff5eeff],
    ['sienna', 0xa0522dff],
    ['silver', 0xc0c0c0ff],
    ['skyblue', 0x87ceebff],
    ['slateblue', 0x6a5acdff],
    ['slategray', 0x708090ff],
    ['slategrey', 0x708090ff],
    ['snow', 0xfffafaff],
    ['springgreen', 0x00ff7fff],
    ['steelblue', 0x4682b4ff],
    ['tan', 0xd2b48cff],
    ['teal', 0x008080ff],
    ['thistle', 0xd8bfd8ff],
    ['tomato', 0xff6347ff],
    ['turquoise', 0x40e0d0ff],
    ['violet', 0xee82eeff],
    ['wheat', 0xf5deb3ff],
    ['white', 0xffffffff],
    ['whitesmoke', 0xf5f5f5ff],
    ['yellow', 0xffff00ff],
    ['yellowgreen', 0x9acd32ff]
]);

const INV_15 = 1 / 15;
const INV_255 = 1 / 255;

function hexNibble(code: number): number {
    if (code >= 48 && code <= 57) {
        return code - 48;
    }
    if (code >= 97 && code <= 102) {
        return code - 87;
    }
    if (code >= 65 && code <= 70) {
        return code - 55;
    }
    return -1;
}

/**
 * Zero-allocation color parser populating `out` in place.
 * Supports:
 * - `Color` instance
 * - `[r, g, b]` or `[r, g, b, a]` numeric tuples (0..1 linear/HDR)
 * - Finite `0xRRGGBB` numbers
 * - `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` hex strings
 * - CSS named colors and `'transparent'` (case-normalized only on miss)
 */
export function parseColorInto(value: unknown, out: Color): boolean {
    if (value instanceof Color) {
        out.copy(value);
        return true;
    }

    if (typeof value === 'string') {
        const len = value.length;
        if (len === 0) {
            return false;
        }

        if (value.charCodeAt(0) === 35) {
            if (len === 4) {
                const r = hexNibble(value.charCodeAt(1));
                const g = hexNibble(value.charCodeAt(2));
                const b = hexNibble(value.charCodeAt(3));
                if ((r | g | b) < 0) {
                    return false;
                }
                out.set(r * INV_15, g * INV_15, b * INV_15, 1);
                return true;
            }
            if (len === 5) {
                const r = hexNibble(value.charCodeAt(1));
                const g = hexNibble(value.charCodeAt(2));
                const b = hexNibble(value.charCodeAt(3));
                const a = hexNibble(value.charCodeAt(4));
                if ((r | g | b | a) < 0) {
                    return false;
                }
                out.set(r * INV_15, g * INV_15, b * INV_15, a * INV_15);
                return true;
            }
            if (len === 7) {
                const r1 = hexNibble(value.charCodeAt(1));
                const r2 = hexNibble(value.charCodeAt(2));
                const g1 = hexNibble(value.charCodeAt(3));
                const g2 = hexNibble(value.charCodeAt(4));
                const b1 = hexNibble(value.charCodeAt(5));
                const b2 = hexNibble(value.charCodeAt(6));
                if ((r1 | r2 | g1 | g2 | b1 | b2) < 0) {
                    return false;
                }
                out.set(((r1 << 4) | r2) * INV_255, ((g1 << 4) | g2) * INV_255, ((b1 << 4) | b2) * INV_255, 1);
                return true;
            }
            if (len === 9) {
                const r1 = hexNibble(value.charCodeAt(1));
                const r2 = hexNibble(value.charCodeAt(2));
                const g1 = hexNibble(value.charCodeAt(3));
                const g2 = hexNibble(value.charCodeAt(4));
                const b1 = hexNibble(value.charCodeAt(5));
                const b2 = hexNibble(value.charCodeAt(6));
                const a1 = hexNibble(value.charCodeAt(7));
                const a2 = hexNibble(value.charCodeAt(8));
                if ((r1 | r2 | g1 | g2 | b1 | b2 | a1 | a2) < 0) {
                    return false;
                }
                out.set(
                    ((r1 << 4) | r2) * INV_255,
                    ((g1 << 4) | g2) * INV_255,
                    ((b1 << 4) | b2) * INV_255,
                    ((a1 << 4) | a2) * INV_255
                );
                return true;
            }
            return false;
        }

        let packed = CSS_NAMED_COLORS.get(value);
        if (packed === undefined) {
            packed = CSS_NAMED_COLORS.get(value.toLowerCase());
            if (packed === undefined) {
                return false;
            }
        }
        out.set(
            ((packed >>> 24) & 0xff) * INV_255,
            ((packed >>> 16) & 0xff) * INV_255,
            ((packed >>> 8) & 0xff) * INV_255,
            (packed & 0xff) * INV_255
        );
        return true;
    }

    if (Array.isArray(value)) {
        const len = value.length;
        if (len === 3) {
            const r = value[0];
            const g = value[1];
            const b = value[2];
            if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') {
                return false;
            }
            out.set(r, g, b, 1);
            return true;
        }
        if (len === 4) {
            const r = value[0];
            const g = value[1];
            const b = value[2];
            const a = value[3];
            if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number' || typeof a !== 'number') {
                return false;
            }
            out.set(r, g, b, a);
            return true;
        }
        return false;
    }

    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            return false;
        }
        const hex = value >>> 0;
        out.set(((hex >>> 16) & 0xff) * INV_255, ((hex >>> 8) & 0xff) * INV_255, (hex & 0xff) * INV_255, 1);
        return true;
    }

    if (value !== null && typeof value === 'object') {
        const c = value as { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
        if (typeof c.r === 'number' && typeof c.g === 'number' && typeof c.b === 'number') {
            out.set(c.r, c.g, c.b, typeof c.a === 'number' ? c.a : 1);
            return true;
        }
    }

    return false;
}
